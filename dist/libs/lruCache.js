import { LRUCache } from "lru-cache";
import { SMART_CACHE } from "../configs/constants.js";
const SIX_HOURS_IN_MS = 1000 * 60 * 60 * 6;
export const defaultTTL = SIX_HOURS_IN_MS;
export function estimateEntryBytes(body) {
    if (typeof body === "string")
        return Math.max(1, Buffer.byteLength(body, "utf8"));
    if (Buffer.isBuffer(body))
        return Math.max(1, body.length);
    try {
        return Math.max(1, Buffer.byteLength(JSON.stringify(body), "utf8"));
    }
    catch {
        return 1024;
    }
}
export const cache = new LRUCache({
    max: SMART_CACHE.MAX_ENTRIES,
    maxSize: SMART_CACHE.MAX_SIZE_BYTES,
    sizeCalculation: (entry) => entry.sizeBytes,
    allowStale: false,
    updateAgeOnGet: false,
    updateAgeOnHas: false,
    ttl: defaultTTL,
});
