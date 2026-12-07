export const FETCH = {
    MAX_RETRIES: 3,
    RETRY_DELAY_MS: 300,
    RETRY_JITTER_MS: 150,
    MAX_RETRY_AFTER_MS: 3000,
    REQUEST_TIMEOUT_MS: 8000,
    SLOW_REQUEST_THRESHOLD_MS: 3000,
    RESOLVE_URL_TIMEOUT_MS: 8000,
    MAX_CONCURRENT_PER_HOST: 8,
    MAX_QUEUE_PER_HOST: 100,
    MAX_DNS_CACHE_ENTRIES: 200,
};
export const NON_RETRIABLE_HTTP_STATUSES = new Set([400, 401, 403, 404, 410, 422, 451]);
export const ENABLE_ENDPOINT_CACHE = process.env.ENABLE_ENDPOINT_CACHE === "true";
const parsedRateMax = Number(process.env.RATE_LIMIT_MAX);
const parsedRateWindow = Number(process.env.RATE_LIMIT_WINDOW_MS);
export const RATE_LIMIT = {
    MAX_REQUESTS: Number.isInteger(parsedRateMax) && parsedRateMax >= 0 ? parsedRateMax : 120,
    WINDOW_MS: Number.isInteger(parsedRateWindow) && parsedRateWindow >= 1000 ? parsedRateWindow : 60_000,
    MAX_BUCKETS: 10_000,
};
export const SLOW_ROUTE_THRESHOLD_MS = 3000;
export const SMART_CACHE = {
    MAX_ENTRIES: 500,
    MAX_SIZE_BYTES: 25 * 1024 * 1024,
    MAX_STALE_WINDOW_MS: 5 * 60 * 1000,
};
export const CREDENTIALS_PLACEHOLDER = "GANTI_DENGAN";
export const CLOUDFLARE_CHALLENGE_TITLE = "<title>Just a moment...</title>";
export const CACHE_TTL_MINUTES = {
    STATIC: undefined,
    LISTING: 10,
    DETAIL: 30,
    STREAM: 3,
};
export const CLIENT_CACHE_MAX_AGE_MINUTES = 1;
export const ERROR_MESSAGE = {
    NOT_FOUND_DATA: "data tidak ditemukan",
    NOT_FOUND_PAGE: "halaman tidak ditemukan",
    INTERNAL: "Internal Server Error",
};
export const NO_IFRAME_FOUND = "No iframe found";
