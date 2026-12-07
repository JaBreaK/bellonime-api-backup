/**
 * Nilai-nilai konstan yang sebelumnya tersebar (hardcoded) di berbagai file.
 * Dikumpulkan di sini agar mudah di-tuning tanpa menyentuh business logic.
 */

/** Konfigurasi HTTP fetch ke situs sumber. */
export const FETCH = {
  /** Jumlah maksimal percobaan request sebelum menyerah. */
  MAX_RETRIES: 3,
  /** Jeda dasar antar percobaan (ms), dikalikan faktor backoff eksponensial + jitter. */
  RETRY_DELAY_MS: 300,
  /** Jitter acak maksimal (ms) untuk mencegah retry storm bersamaan. */
  RETRY_JITTER_MS: 150,
  /** Batas maksimal honor header Retry-After dari sumber (ms). */
  MAX_RETRY_AFTER_MS: 3000,
  /** Batas waktu satu request (ms). */
  REQUEST_TIMEOUT_MS: 8000,
  /** Request yang melebihi durasi ini akan dicatat sebagai lambat (ms). */
  SLOW_REQUEST_THRESHOLD_MS: 3000,
  /** Timeout khusus saat me-resolve banyak URL sekaligus (ms). */
  RESOLVE_URL_TIMEOUT_MS: 8000,
  /** Batas maksimal request paralel per host sumber (bulkhead). */
  MAX_CONCURRENT_PER_HOST: 8,
  /** Batas maksimal antrean menunggu per host sebelum menolak dengan 503. */
  MAX_QUEUE_PER_HOST: 100,
  /** Batas maksimal entri DNS cache di memori. */
  MAX_DNS_CACHE_ENTRIES: 200,
} as const;

/** Status HTTP dari sumber yang tidak perlu di-retry. */
export const NON_RETRIABLE_HTTP_STATUSES = new Set([400, 401, 403, 404, 410, 422, 451]);

/**
 * Aktifkan cache endpoint hanya bila `ENABLE_ENDPOINT_CACHE=true`.
 * Default false agar seluruh response API selalu fresh dari sumber.
 */
export const ENABLE_ENDPOINT_CACHE = process.env.ENABLE_ENDPOINT_CACHE === "true";

/** Konfigurasi rate limiter per IP (in-memory). Set `RATE_LIMIT_MAX=0` untuk menonaktifkan. */
const parsedRateMax = Number(process.env.RATE_LIMIT_MAX);
const parsedRateWindow = Number(process.env.RATE_LIMIT_WINDOW_MS);

export const RATE_LIMIT = {
  /** Maksimal request per jendela waktu per IP (0 = nonaktif). */
  MAX_REQUESTS: Number.isInteger(parsedRateMax) && parsedRateMax >= 0 ? parsedRateMax : 120,
  /** Durasi jendela waktu dalam ms (default 1 menit). */
  WINDOW_MS:
    Number.isInteger(parsedRateWindow) && parsedRateWindow >= 1000 ? parsedRateWindow : 60_000,
  /** Batas maksimal IP unik yang disimpan di memori. */
  MAX_BUCKETS: 10_000,
} as const;

/** Ambang batas durasi route lambat (ms) untuk logging observabilitas. */
export const SLOW_ROUTE_THRESHOLD_MS = 3000;

/** Konfigurasi batas memori Smart Cache (saat ENABLE_ENDPOINT_CACHE=true). */
export const SMART_CACHE = {
  /** Batas maksimal jumlah entri cache. */
  MAX_ENTRIES: 500,
  /** Batas maksimal total ukuran cache di memori (25 MB). */
  MAX_SIZE_BYTES: 25 * 1024 * 1024,
  /** Batas maksimal jendela stale-while-revalidate (5 menit). */
  MAX_STALE_WINDOW_MS: 5 * 60 * 1000,
} as const;

/** Penanda placeholder yang wajib diganti di `src/credentials.json`. */
export const CREDENTIALS_PLACEHOLDER = "GANTI_DENGAN";

/** Potongan HTML yang menandakan halaman challenge Cloudflare. */
export const CLOUDFLARE_CHALLENGE_TITLE = "<title>Just a moment...</title>";

/** TTL cache server per jenis rute (dalam menit). */
export const CACHE_TTL_MINUTES = {
  /** Data statis seperti daftar rute / genre. */
  STATIC: undefined,
  /** Listing yang sering berubah (home, ongoing, search, dll). */
  LISTING: 10,
  /** Detail anime, episode, dan batch. */
  DETAIL: 30,
  /** Link server streaming yang cepat kadaluarsa. */
  STREAM: 3,
} as const;

/** Cache-Control max-age default untuk client (dalam menit). */
export const CLIENT_CACHE_MAX_AGE_MINUTES = 1;

/** Pesan error yang dipakai berulang kali. */
export const ERROR_MESSAGE = {
  NOT_FOUND_DATA: "data tidak ditemukan",
  NOT_FOUND_PAGE: "halaman tidak ditemukan",
  INTERNAL: "Internal Server Error",
} as const;

/** Nilai default saat tag iframe tidak ditemukan pada HTML sumber. */
export const NO_IFRAME_FOUND = "No iframe found";
