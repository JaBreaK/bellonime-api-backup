import dns from "dns";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { gotScraping } from "got-scraping";
import { CookieJar } from "tough-cookie";
import { CLOUDFLARE_CHALLENGE_TITLE, CREDENTIALS_PLACEHOLDER, FETCH, NON_RETRIABLE_HTTP_STATUSES, } from "../configs/constants.js";
export class FetchError extends Error {
    status;
    retryAfterMs;
    constructor(status, message, retryAfterMs) {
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
let currentSessionToken = { id: `bellonime-session-${sessionSeq}` };
function rotateSessionToken() {
    sessionSeq += 1;
    currentSessionToken = { id: `bellonime-session-${sessionSeq}` };
}
const dnsCache = new Map();
function setDnsCacheEntry(key, entry) {
    if (dnsCache.size >= FETCH.MAX_DNS_CACHE_ENTRIES) {
        const now = Date.now();
        for (const [k, v] of dnsCache) {
            if (now >= v.expiresAt)
                dnsCache.delete(k);
        }
        if (dnsCache.size >= FETCH.MAX_DNS_CACHE_ENTRIES) {
            const oldestKey = dnsCache.keys().next().value;
            if (oldestKey !== undefined)
                dnsCache.delete(oldestKey);
        }
    }
    dnsCache.set(key, entry);
}
const cachedDnsLookup = (hostname, options, callback) => {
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
            }
            else if (typeof address === "string") {
                setDnsCacheEntry(key, { all: false, address, family, expiresAt });
            }
        }
        callback(err, address, family);
    });
};
const scrapingClient = gotScraping.extend({
    http2: false,
    throwHttpErrors: false,
    retry: { limit: 0 },
    timeout: { request: FETCH.REQUEST_TIMEOUT_MS },
    dnsLookup: cachedDnsLookup,
    headerGeneratorOptions: {
        browsers: [{ name: "chrome" }],
        operatingSystems: ["windows"],
    },
});
const hostLimiters = new Map();
function getHostLimiter(host) {
    let state = hostLimiters.get(host);
    if (!state) {
        state = { active: 0, queue: [] };
        hostLimiters.set(host, state);
    }
    return state;
}
async function withHostLimit(host, task) {
    const state = getHostLimiter(host);
    if (state.active >= FETCH.MAX_CONCURRENT_PER_HOST) {
        if (state.queue.length >= FETCH.MAX_QUEUE_PER_HOST) {
            throw new FetchError(503, `Server sibuk, antrean ke ${host} penuh. Coba lagi sebentar.`);
        }
        await new Promise((resolve) => {
            state.queue.push(resolve);
        });
    }
    state.active += 1;
    try {
        return await task();
    }
    finally {
        state.active -= 1;
        const next = state.queue.shift();
        if (next) {
            next();
        }
        else if (state.active === 0) {
            hostLimiters.delete(host);
        }
    }
}
let cachedCreds = null;
const inFlightRequests = new Map();
function readCredentials() {
    if (!fs.existsSync(CREDENTIALS_PATH)) {
        throw new Error("File credentials.json tidak ditemukan di dalam folder src!");
    }
    const stat = fs.statSync(CREDENTIALS_PATH);
    if (cachedCreds && cachedCreds.mtimeMs === stat.mtimeMs) {
        return cachedCreds.data;
    }
    const data = JSON.parse(fs.readFileSync(CREDENTIALS_PATH, "utf-8"));
    cachedCreds = { mtimeMs: stat.mtimeMs, data };
    return data;
}
function isPlaceholder(value) {
    return !value || value.includes(CREDENTIALS_PLACEHOLDER);
}
function normalizeBody(body) {
    if (typeof body === "string")
        return body;
    if (Buffer.isBuffer(body))
        return body.toString("utf-8");
    if (body !== null && typeof body === "object")
        return JSON.stringify(body);
    return String(body ?? "");
}
function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
function parseRetryAfterMs(header) {
    const raw = Array.isArray(header) ? header[0] : header;
    if (!raw)
        return undefined;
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
function isTimeoutError(error) {
    if (!(error instanceof Error))
        return false;
    const code = error.code;
    return (error.name === "TimeoutError" ||
        code === "ETIMEDOUT" ||
        code === "ECONNABORTED" ||
        error.message.toLowerCase().includes("timeout"));
}
async function buildCloudflareSession(targetDomain) {
    const { userAgent, cfCookie } = readCredentials();
    if (isPlaceholder(userAgent) || isPlaceholder(cfCookie)) {
        throw new Error("Harap isi userAgent dan cfCookie yang valid di dalam src/credentials.json");
    }
    const cookieJar = new CookieJar();
    await cookieJar.setCookie(`cf_clearance=${cfCookie}`, `https://${targetDomain}`);
    return { cookieJar, userAgent };
}
function buildRequestOptions(url, referer, options, session) {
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
async function requestOnce(url, referer, options, useCookie, targetDomain) {
    const session = useCookie ? await buildCloudflareSession(targetDomain) : undefined;
    const startTime = Date.now();
    const response = await scrapingClient(buildRequestOptions(url, referer, options, session));
    const body = normalizeBody(response.body);
    const duration = Date.now() - startTime;
    if (duration > FETCH.SLOW_REQUEST_THRESHOLD_MS) {
        console.warn(`[SLOW FETCH] ${url} took ${duration}ms`);
    }
    if (response.statusCode === 403) {
        rotateSessionToken();
        throw new FetchError(403, "HTTP 403 – cf_clearance cookie kadaluarsa atau tidak valid. " +
            "Perbarui credentials.json dengan cookie baru dari browser.");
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
async function fetchWithRetry(url, referer, options, useCookie = false) {
    const targetDomain = new URL(url).hostname;
    let lastError = null;
    for (let attempt = 1; attempt <= FETCH.MAX_RETRIES; attempt++) {
        try {
            return await withHostLimit(targetDomain, () => requestOnce(url, referer, options, useCookie, targetDomain));
        }
        catch (error) {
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
    throw new FetchError(status, `Gagal fetch setelah ${FETCH.MAX_RETRIES} percobaan. Error: ${lastMessage}`);
}
function buildInFlightKey(url, options, useCookie) {
    const method = (options?.method ?? "GET").toUpperCase();
    const form = options?.form;
    let formKey = "";
    if (form) {
        try {
            formKey = JSON.stringify(form);
        }
        catch {
            formKey = String(Date.now());
        }
    }
    return `${method}|${url}|${useCookie ? 1 : 0}|${formKey}`;
}
function fetchCoalesced(url, referer, options, useCookie = false) {
    const key = buildInFlightKey(url, options, useCookie);
    const existing = inFlightRequests.get(key);
    if (existing)
        return existing;
    const promise = fetchWithRetry(url, referer, options, useCookie).finally(() => {
        inFlightRequests.delete(key);
    });
    inFlightRequests.set(key, promise);
    return promise;
}
export async function belloFetch(url, referer, options, useCookie = false) {
    const response = await fetchCoalesced(url, referer, options, useCookie);
    return response.body;
}
export async function getFinalUrl(url, referer, options, useCookie = false) {
    const response = await fetchCoalesced(url, referer, { ...options, method: "HEAD" }, useCookie);
    return response.url;
}
export function getFetcherMetrics() {
    const hostLimiterStats = {};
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
export function getFinalUrls(urls, referer, config) {
    if (urls.length === 0)
        return Promise.resolve([]);
    return Promise.all(urls.map((url) => getFinalUrl(url, referer, config.options, config.useCookie).catch(() => url)));
}
