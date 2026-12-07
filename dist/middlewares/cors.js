import cors from "cors";
import { AppError } from "../helpers/error.js";
const ORIGIN_SEPARATOR = ",";
const WILDCARD_ORIGIN = "*";
function readAllowedOrigins() {
    const raw = process.env.ALLOWED_ORIGINS?.trim();
    if (!raw)
        return [WILDCARD_ORIGIN];
    return raw
        .split(ORIGIN_SEPARATOR)
        .map((origin) => origin.trim())
        .filter(Boolean);
}
export default function corsMiddleware() {
    const allowedOrigins = readAllowedOrigins();
    return cors({
        origin: (origin, callback) => {
            const isAllowed = !origin || allowedOrigins.includes(WILDCARD_ORIGIN) || allowedOrigins.includes(origin);
            if (isAllowed)
                return callback(null, true);
            callback(new AppError(403, "Not allowed by CORS"));
        },
    });
}
