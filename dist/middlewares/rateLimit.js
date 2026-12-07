import { RATE_LIMIT } from "../configs/constants.js";
import generatePayload from "../helpers/payload.js";
const DEFAULT_SKIP_PATHS = new Set(["/health"]);
export default function rateLimitMiddleware(options) {
    const maxRequests = options?.maxRequests ?? RATE_LIMIT.MAX_REQUESTS;
    const windowMs = options?.windowMs ?? RATE_LIMIT.WINDOW_MS;
    const maxBuckets = options?.maxBuckets ?? RATE_LIMIT.MAX_BUCKETS;
    const skipPaths = options?.skipPaths ?? DEFAULT_SKIP_PATHS;
    if (maxRequests <= 0) {
        return (_req, _res, next) => next();
    }
    const buckets = new Map();
    const cleanupTimer = setInterval(() => {
        const now = Date.now();
        for (const [key, bucket] of buckets) {
            if (now >= bucket.resetAt)
                buckets.delete(key);
        }
    }, Math.max(windowMs, 30_000));
    cleanupTimer.unref();
    return (req, res, next) => {
        if (skipPaths.has(req.path))
            return next();
        const ip = req.ip || req.socket?.remoteAddress || "unknown";
        const now = Date.now();
        let bucket = buckets.get(ip);
        if (!bucket || now >= bucket.resetAt) {
            if (buckets.size >= maxBuckets) {
                const oldestKey = buckets.keys().next().value;
                if (oldestKey !== undefined)
                    buckets.delete(oldestKey);
            }
            bucket = { count: 0, resetAt: now + windowMs };
            buckets.set(ip, bucket);
        }
        bucket.count += 1;
        const remaining = Math.max(0, maxRequests - bucket.count);
        const resetSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
        res.setHeader("RateLimit-Limit", String(maxRequests));
        res.setHeader("RateLimit-Remaining", String(remaining));
        res.setHeader("RateLimit-Reset", String(resetSeconds));
        if (bucket.count > maxRequests) {
            res.setHeader("Retry-After", String(resetSeconds));
            res.status(429).json(generatePayload(res, {
                message: `Terlalu banyak request. Coba lagi dalam ${resetSeconds} detik.`,
            }));
            return;
        }
        next();
    };
}
