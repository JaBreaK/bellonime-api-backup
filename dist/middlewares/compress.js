import zlib from "zlib";
const MIN_COMPRESS_BYTES = 1024;
const GZIP_OPTIONS = { level: 4 };
export default function compressMiddleware() {
    return (req, res, next) => {
        if (req.method === "HEAD")
            return next();
        const acceptEncoding = req.headers["accept-encoding"];
        if (typeof acceptEncoding !== "string" || !acceptEncoding.includes("gzip")) {
            return next();
        }
        const originalSend = res.send.bind(res);
        res.send = ((body) => {
            if (res.headersSent ||
                res.writableEnded ||
                res.destroyed ||
                res.getHeader("Content-Encoding")) {
                return originalSend(body);
            }
            if (typeof body !== "string" && !Buffer.isBuffer(body)) {
                return originalSend(body);
            }
            const byteLength = Buffer.isBuffer(body) ? body.length : Buffer.byteLength(body);
            if (byteLength < MIN_COMPRESS_BYTES) {
                return originalSend(body);
            }
            zlib.gzip(body, GZIP_OPTIONS, (err, compressed) => {
                if (res.headersSent || res.writableEnded || res.destroyed)
                    return;
                if (err) {
                    originalSend(body);
                    return;
                }
                res.setHeader("Content-Encoding", "gzip");
                res.setHeader("Vary", "Accept-Encoding");
                res.removeHeader("Content-Length");
                originalSend(compressed);
            });
            return res;
        });
        next();
    };
}
