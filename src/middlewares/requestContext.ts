import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";

import { SLOW_ROUTE_THRESHOLD_MS } from "@configs/constants.js";

const SAFE_REQUEST_ID_PATTERN = /^[a-zA-Z0-9._-]{1,64}$/;

/**
 * Menambahkan `X-Request-Id` untuk tracing request/error dan mencatat peringatan
 * bila durasi route melebihi ambang batas lambat.
 */
export default function requestContext() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const incoming = req.headers["x-request-id"];
    const requestId =
      typeof incoming === "string" && SAFE_REQUEST_ID_PATTERN.test(incoming)
        ? incoming
        : crypto.randomUUID();

    res.locals.requestId = requestId;
    res.setHeader("X-Request-Id", requestId);

    const startedAt = performance.now();
    res.on("finish", () => {
      const durationMs = Math.round(performance.now() - startedAt);
      if (durationMs > SLOW_ROUTE_THRESHOLD_MS) {
        console.warn(
          `[SLOW ROUTE] [${requestId}] ${req.method} ${req.originalUrl} ${res.statusCode} (${durationMs}ms)`
        );
      }
    });

    next();
  };
}
