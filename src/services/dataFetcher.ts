import dns from "dns";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

import { gotScraping, type Options } from "got-scraping";
import { CookieJar } from "tough-cookie";

import {
  CLOUDFLARE_CHALLENGE_TITLE,
  CREDENTIALS_PLACEHOLDER,
  FETCH,
  NON_RETRIABLE_HTTP_STATUSES,
} from "@configs/constants.js";

interface Credentials {
  userAgent: string;
  cfCookie: string;
}

/** Bagian response yang benar-benar dipakai aplikasi. */
interface FetchResponse {
  body: string;
  url: string;
  statusCode: number;
}

/** Error HTTP terstruktur dari layer fetch agar status code dapat dicek langsung. */
export class FetchError extends Error {
  public readonly status: number;
  public readonly retryAfterMs?: number;

  constructor(status: number, message: string, retryAfterMs?: number) {
    super(message);
    this.name = "FetchError";
    this.status = status;
    this.retryAfterMs = retryAfterMs;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

const SERVICES_DIR = path.dirname(fileURLToPath(import.meta.url));
const CREDENTIALS_PATH = path.resolve(SERVICES_DIR, "..", "credentials.json");
const DNS_CACHE_TTL_MS = 60_000;

let sessionSeq = 1;
let currentSessionToken: { id: string } = { id: `bellonime-session-${sessionSeq}` };

function rotateSessionToken(): void {
  sessionSeq += 1;
  currentSessionToken = { id: `bellonime-session-${sessionSeq}` };
}

type DnsEntry =
  | { all: true; addresses: dns.LookupAddress[]; expiresAt: number }
  | { all: false; address: string; family: number; expiresAt: number };

const dnsCache = new Map<string, DnsEntry>();

function setDnsCacheEntry(key: string, entry: DnsEntry): void {
  if (dnsCache.size >= FETCH.MAX_DNS_CACHE_ENTRIES) {
    const now = Date.now();
    for (const [k, v] of dnsCache) {
      if (now >= v.expiresAt) dnsCache.delete(k);
    }
    if (dnsCache.size >= FETCH.MAX_DNS_CACHE_ENTRIES) {
      const oldestKey = dnsCache.keys().next().value;
      if (oldestKey !== undefined) dnsCache.delete(oldestKey);
    }
  }
  dnsCache.set(key, entry);
}

const cachedDnsLookup: NonNullable<Options["dnsLookup"]> = (hostname, options, callback) => {
  const opts = typeof options === "object" && options !== null ? options : {};
  const wantAll = Boolean(opts.all);
  const key = `${hostname}:${opts.family ?? 0}:${wantAll ? 1 : 0}`;
  const cached = dnsCache.get(key);

  if (cached && Date.now() < cached.expiresAt) {
    if (cached.all && wantAll) {
      return callback(null, cached.addresses);
    }
    if (!cached.all && !wantAll) {
      return callback(null, cached.address, cached.family);
    }
  }

  dns.lookup(hostname, options, (err, address, family) => {
    if (!err) {
      const expiresAt = Date.now() + DNS_CACHE_TTL_MS;
      if (wantAll && Array.isArray(address)) {
        setDnsCacheEntry(key, { all: true, addresses: address, expiresAt });
      } else if (typeof address === "string") {
        setDnsCacheEntry(key, { all: false, address, family, expiresAt });
      }
    }
    (callback as Function)(err, address, family);
  });
};

/** Client gotScraping persisten dengan DNS cache & non-throwing HTTP status. */
const scrapingClient = gotScraping.extend({
  http2: false, // MATIKAN HTTP2 MENCEGAH STUCK TIMEOUT
  throwHttpErrors: false,
  retry: { limit: 0 },
  timeout: { request: FETCH.REQUEST_TIMEOUT_MS },
  dnsLookup: cachedDnsLookup,
  headerGeneratorOptions: {
    browsers: [{ name: "chrome" }],
    operatingSystems: ["windows"],
  },
});

/** Bulkhead pembatas konkurensi per host agar upstream tidak rate-limit/ban. */
interface HostLimiterState {
  active: number;
  queue: Array<() => void>;
}

const hostLimiters = new Map<string, HostLimiterState>();

function getHostLimiter(host: string): HostLimiterState {
  let state = hostLimiters.get(host);
  if (!state) {
    state = { active: 0, queue: [] };
    hostLimiters.set(host, state);
  }
  return state;
}

async function withHostLimit<T>(host: string, task: () => Promise<T>): Promise<T> {
  const state = getHostLimiter(host);

  if (state.active >= FETCH.MAX_CONCURRENT_PER_HOST) {
    if (state.queue.length >= FETCH.MAX_QUEUE_PER_HOST) {
      throw new FetchError(503, `Server sibuk, antrean ke ${host} penuh. Coba lagi sebentar.`);
    }
    await new Promise<void>((resolve) => {
      state.queue.push(resolve);
    });
  }

  state.active += 1;
  try {
    return await task();
  } finally {
    state.active -= 1;
    const next = state.queue.shift();
    if (next) {
      next();
    } else if (state.active === 0) {
      hostLimiters.delete(host);
    }
  }
}

let cachedCreds: { mtimeMs: number; data: Credentials } | null = null;
const inFlightRequests = new Map<string, Promise<FetchResponse>>();

function readCredentials(): Credentials {
  if (!fs.existsSync(CREDENTIALS_PATH)) {
    throw new Error("File credentials.json tidak ditemukan di dalam folder src!");
  }

  const stat = fs.statSync(CREDENTIALS_PATH);
  if (cachedCreds && cachedCreds.mtimeMs === stat.mtimeMs) {
    return cachedCreds.data;
  }

  const data = JSON.parse(fs.readFileSync(CREDENTIALS_PATH, "utf-8")) as Credentials;
  cachedCreds = { mtimeMs: stat.mtimeMs, data };
  return data;
}

function isPlaceholder(value?: string): boolean {
  return !value || value.includes(CREDENTIALS_PLACEHOLDER);
}

function normalizeBody(body: unknown): string {
  if (typeof body === "string") return body;
  if (Buffer.isBuffer(body)) return body.toString("utf-8");
  if (body !== null && typeof body === "object") return JSON.stringify(body);

  return String(body ?? "");
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(header?: string | string[]): number | undefined {
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) return undefined;

  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(seconds * 1000, FETCH.MAX_RETRY_AFTER_MS);
  }

  const dateMs = Date.parse(raw) - Date.now();
  if (Number.isFinite(dateMs) && dateMs > 0) {
    return Math.min(dateMs, FETCH.MAX_RETRY_AFTER_MS);
  }

  return undefined;
}

function isTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = (error as { code?: string }).code;
  return (
    error.name === "TimeoutError" ||
    code === "ETIMEDOUT" ||
    code === "ECONNABORTED" ||
    error.message.toLowerCase().includes("timeout")
  );
}

/**
 * Menyiapkan cookie jar Cloudflare dari credentials.json.
 * Credentials otomatis dibaca ulang jika mtime file berubah.
 */
async function buildCloudflareSession(targetDomain: string) {
  const { userAgent, cfCookie } = readCredentials();

  if (isPlaceholder(userAgent) || isPlaceholder(cfCookie)) {
    throw new Error(
      "Harap isi userAgent dan cfCookie yang valid di dalam src/credentials.json"
    );
  }

  const cookieJar = new CookieJar();
  await cookieJar.setCookie(`cf_clearance=${cfCookie}`, `https://${targetDomain}`);

  return { cookieJar, userAgent };
}

function buildRequestOptions(
  url: string,
  referer: string,
  options: Options | undefined,
  session: { cookieJar: CookieJar; userAgent: string } | undefined
) {
  return {
    url,
    ...(session ? { cookieJar: session.cookieJar } : { sessionToken: currentSessionToken }),
    ...options,
    headers: {
      ...(session ? { "User-Agent": session.userAgent } : {}),
      Referer: referer,
      ...options?.headers,
    },
  };
}

async function requestOnce(
  url: string,
  referer: string,
  options: Options | undefined,
  useCookie: boolean,
  targetDomain: string
): Promise<FetchResponse> {
  const session = useCookie ? await buildCloudflareSession(targetDomain) : undefined;
  const startTime = Date.now();

  const response = await scrapingClient(
    buildRequestOptions(url, referer, options, session) as never
  );
  const body = normalizeBody(response.body);
  const duration = Date.now() - startTime;

  if (duration > FETCH.SLOW_REQUEST_THRESHOLD_MS) {
    console.warn(`[SLOW FETCH] ${url} took ${duration}ms`);
  }

  if (response.statusCode === 403) {
    rotateSessionToken();
    throw new FetchError(
      403,
      "HTTP 403 – cf_clearance cookie kadaluarsa atau tidak valid. " +
        "Perbarui credentials.json dengan cookie baru dari browser."
    );
  }

  if (response.statusCode !== 200) {
    const retryAfterMs = parseRetryAfterMs(response.headers["retry-after"]);
    throw new FetchError(response.statusCode, `HTTP Error ${response.statusCode}`, retryAfterMs);
  }

  if (body.includes(CLOUDFLARE_CHALLENGE_TITLE)) {
    rotateSessionToken();
    throw new FetchError(403, "Kena challenge Cloudflare");
  }

  return {
    body,
    url: response.url,
    statusCode: response.statusCode,
  };
}

async function fetchWithRetry(
  url: string,
  referer: string,
  options?: Options,
  useCookie = false
): Promise<FetchResponse> {
  const targetDomain = new URL(url).hostname;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= FETCH.MAX_RETRIES; attempt++) {
    try {
      return await withHostLimit(targetDomain, () =>
        requestOnce(url, referer, options, useCookie, targetDomain)
      );
    } catch (error) {
      if (error instanceof FetchError && NON_RETRIABLE_HTTP_STATUSES.has(error.status)) {
        throw error;
      }

      const failure = error instanceof Error ? error : new Error(String(error));
      console.debug(`[DEBUG] Error at attempt ${attempt}:`, failure.message);
      lastError = error;

      if (attempt < FETCH.MAX_RETRIES) {
        const retryAfter = error instanceof FetchError ? error.retryAfterMs : undefined;
        const backoff = FETCH.RETRY_DELAY_MS * Math.pow(2, attempt - 1);
        const jitter = Math.floor(Math.random() * FETCH.RETRY_JITTER_MS);
        await delay(retryAfter ?? backoff + jitter);
      }
    }
  }

  const lastMessage = lastError instanceof Error ? lastError.message : String(lastError);
  const status = isTimeoutError(lastError) ? 504 : 502;
  throw new FetchError(
    status,
    `Gagal fetch setelah ${FETCH.MAX_RETRIES} percobaan. Error: ${lastMessage}`
  );
}

function buildInFlightKey(
  url: string,
  options: Options | undefined,
  useCookie: boolean
): string {
  const method = (options?.method ?? "GET").toUpperCase();
  const form = (options as { form?: Record<string, unknown> } | undefined)?.form;
  let formKey = "";
  if (form) {
    try {
      formKey = JSON.stringify(form);
    } catch {
      formKey = String(Date.now());
    }
  }
  return `${method}|${url}|${useCookie ? 1 : 0}|${formKey}`;
}

function fetchCoalesced(
  url: string,
  referer: string,
  options?: Options,
  useCookie = false
): Promise<FetchResponse> {
  const key = buildInFlightKey(url, options, useCookie);
  const existing = inFlightRequests.get(key);
  if (existing) return existing;

  const promise = fetchWithRetry(url, referer, options, useCookie).finally(() => {
    inFlightRequests.delete(key);
  });

  inFlightRequests.set(key, promise);
  return promise;
}

/** Mengambil body HTML/JSON dari sebuah URL sumber. */
export async function belloFetch(
  url: string,
  referer: string,
  options?: Options,
  useCookie = false
): Promise<string> {
  const response = await fetchCoalesced(url, referer, options, useCookie);

  return response.body;
}

/** Mengikuti redirect sebuah URL dan mengembalikan URL akhirnya. */
export async function getFinalUrl(
  url: string,
  referer: string,
  options?: Options,
  useCookie = false
): Promise<string> {
  const response = await fetchCoalesced(
    url,
    referer,
    { ...options, method: "HEAD" } as unknown as Options,
    useCookie
  );

  return response.url;
}

/** Mengembalikan ringkasan metrik runtime layer fetch untuk endpoint `/health`. */
export function getFetcherMetrics() {
  const hostLimiterStats: Record<string, { active: number; queued: number }> = {};
  for (const [host, state] of hostLimiters) {
    hostLimiterStats[host] = { active: state.active, queued: state.queue.length };
  }

  return {
    inFlightRequests: inFlightRequests.size,
    dnsCacheSize: dnsCache.size,
    sessionSeq,
    hostLimiters: hostLimiterStats,
  };
}

/**
 * Versi paralel dari {@link getFinalUrl}. URL yang gagal di-resolve
 * dikembalikan apa adanya agar hasil tetap sejajar dengan input.
 */
export function getFinalUrls(
  urls: string[],
  referer: string,
  config: { options?: Options; useCookie?: boolean }
): Promise<string[]> {
  if (urls.length === 0) return Promise.resolve([]);

  return Promise.all(
    urls.map((url) =>
      getFinalUrl(url, referer, config.options, config.useCookie).catch(() => url)
    )
  );
}
