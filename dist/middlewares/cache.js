import path from "path";
import { CLIENT_CACHE_MAX_AGE_MINUTES, ENABLE_ENDPOINT_CACHE, SMART_CACHE, } from "../configs/constants.js";
import { cache, defaultTTL, estimateEntryBytes } from "../libs/lruCache.js";
const MINUTE_IN_MS = 1000 * 60;
const REVALIDATE_HEADER = "x-cache-revalidate";
const revalidatingKeys = new Set();
function buildCacheKey(req) {
    return path.join(req.originalUrl, "/").replace(/\\/g, "/");
}
function sendCached(res, cached) {
    if (typeof cached === "object" && cached !== null)
        return res.json(cached);
    if (typeof cached === "string")
        return res.send(cached);
    return res.send(String(cached));
}
function storeEntry(key, body, freshTtlMs) {
    const now = Date.now();
    const staleWindowMs = Math.min(freshTtlMs, SMART_CACHE.MAX_STALE_WINDOW_MS);
    const totalTtlMs = freshTtlMs + staleWindowMs;
    cache.set(key, {
        body,
        freshUntil: now + freshTtlMs,
        staleUntil: now + totalTtlMs,
        sizeBytes: estimateEntryBytes(body),
    }, { ttl: totalTtlMs });
}
function triggerBackgroundRevalidate(req, key) {
    const localPort = req.socket?.localPort;
    if (!localPort || revalidatingKeys.has(key))
        return;
    revalidatingKeys.add(key);
    const url = `http://127.0.0.1:${localPort}${req.originalUrl}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    timer.unref();
    fetch(url, {
        method: "GET",
        headers: { [REVALIDATE_HEADER]: "1" },
        signal: controller.signal,
    })
        .then((r) => r.arrayBuffer())
        .catch(() => {
    })
        .finally(() => {
        clearTimeout(timer);
        revalidatingKeys.delete(key);
    });
}
function captureJsonResponse(res, key, ttl) {
    const originalJson = res.json.bind(res);
    res.json = (body) => {
        if (res.statusCode < 400 && body?.ok) {
            storeEntry(key, body, ttl);
        }
        return originalJson(body);
    };
}
function captureTextResponse(res, key, ttl) {
    const originalSend = res.send.bind(res);
    res.send = (body) => {
        if (res.statusCode < 400 && body !== undefined && body !== null) {
            storeEntry(key, body, ttl);
        }
        return originalSend(body);
    };
}
export function serverCache(ttl, responseType = "json", forceEnabled) {
    const enabled = forceEnabled ?? ENABLE_ENDPOINT_CACHE;
    if (!enabled) {
        return (_req, res, next) => {
            res.setHeader("X-Cache", "BYPASS");
            next();
        };
    }
    return (req, res, next) => {
        const key = buildCacheKey(req);
        const isRevalidate = req.headers[REVALIDATE_HEADER] === "1";
        if (!isRevalidate) {
            const entry = cache.get(key);
            if (entry) {
                const now = Date.now();
                if (now < entry.freshUntil) {
                    res.setHeader("X-Cache", "HIT");
                    return sendCached(res, entry.body);
                }
                if (now < entry.staleUntil) {
                    res.setHeader("X-Cache", "STALE");
                    triggerBackgroundRevalidate(req, key);
                    return sendCached(res, entry.body);
                }
            }
        }
        res.setHeader("X-Cache", isRevalidate ? "REVALIDATE" : "MISS");
        const resolvedTTL = ttl ? MINUTE_IN_MS * ttl : defaultTTL;
        if (responseType === "json") {
            captureJsonResponse(res, key, resolvedTTL);
        }
        else {
            captureTextResponse(res, key, resolvedTTL);
        }
        next();
    };
}
export function clientCache(maxAge = CLIENT_CACHE_MAX_AGE_MINUTES) {
    const maxAgeInSeconds = maxAge * 60;
    return (_req, res, next) => {
        res.setHeader("Cache-Control", `public, max-age=${maxAgeInSeconds}`);
        next();
    };
}
