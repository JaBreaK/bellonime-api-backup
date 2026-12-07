import path from "path";
import { fileURLToPath } from "url";

import express from "express";
import "dotenv/config";

import { otakudesuInfo, otakudesuRoute } from "@otakudesu/index.js";
import { samehadakuInfo, samehadakuRoute } from "@samehadaku/index.js";
import animeConfig from "@configs/animeConfig.js";
import { ENABLE_ENDPOINT_CACHE } from "@configs/constants.js";
import compressMiddleware from "@middlewares/compress.js";
import corsMiddleware from "@middlewares/cors.js";
import errorHandler from "@middlewares/errorHandler.js";
import rateLimitMiddleware from "@middlewares/rateLimit.js";
import requestContext from "@middlewares/requestContext.js";
import requestLogger from "@middlewares/requestLogger.js";
import securityHeaders from "@middlewares/security.js";
import { clientCache } from "@middlewares/cache.js";
import mainRoute from "@routes/mainRoute.js";

const { PORT } = animeConfig;
const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "public");

const app = express();
app.disable("x-powered-by");
app.set("etag", false);
app.set("trust proxy", 1);

// MIDDLEWARES
app.use(requestContext());
app.use(securityHeaders());
app.use(corsMiddleware());
app.use(compressMiddleware());
app.use(express.static(PUBLIC_DIR, { maxAge: "1h" }));
app.use(rateLimitMiddleware());
app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: true, limit: "100kb" }));
if (ENABLE_ENDPOINT_CACHE) {
  app.use(clientCache());
  app.use((req, res, next) => {
    if (req.method === "GET") {
      res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600");
    }
    next();
  });
} else {
  app.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    next();
  });
}
app.use(requestLogger());

// RUTE SUMBER
app.use(otakudesuInfo.baseUrlPath, otakudesuRoute);
app.use(samehadakuInfo.baseUrlPath, samehadakuRoute);

// RUTE UTAMA
app.use(mainRoute);

// ERROR HANDLER
app.use(errorHandler);

const server = app.listen(PORT, () => {
  console.log(`SERVER BERJALAN DI http://localhost:${PORT}`);
});

// Timeout koneksi HTTP agar socket menggantung tidak menghabiskan resource
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
server.requestTimeout = 30_000;

let isShuttingDown = false;

function gracefulShutdown(signal: string, exitCode = 0): void {
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.log(`[SHUTDOWN] Menerima ${signal}, menutup server secara bersih...`);

  const forceExitTimer = setTimeout(() => {
    console.error("[SHUTDOWN] Timeout menutup koneksi, keluar paksa.");
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref();

  server.close((err) => {
    clearTimeout(forceExitTimer);
    if (err) {
      console.error("[SHUTDOWN] Error saat menutup server:", err);
      process.exit(1);
    }
    process.exit(exitCode);
  });
}

process.on("SIGTERM", () => gracefulShutdown("SIGTERM", 0));
process.on("SIGINT", () => gracefulShutdown("SIGINT", 0));

process.on("unhandledRejection", (reason) => {
  console.error("[UNHANDLED REJECTION]", reason);
});

process.on("uncaughtException", (error) => {
  console.error("[UNCAUGHT EXCEPTION]", error);
  gracefulShutdown("uncaughtException", 1);
});
