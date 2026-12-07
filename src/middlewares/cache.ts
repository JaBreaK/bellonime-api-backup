import type { NextFunction, Request, Response } from "express";
import path from "path";

import {
  CLIENT_CACHE_MAX_AGE_MINUTES,
  ENABLE_ENDPOINT_CACHE,
  SMART_CACHE,
} from "@configs/constants.js";
import type { Payload } from "@helpers/payload.js";
import { cache, defaultTTL, estimateEntryBytes } from "@libs/lruCache.js";

type ResponseType = "json" | "text";

const MINUTE_IN_MS = 1000 * 60;
const REVALIDATE_HEADER = "x-cache-revalidate";
const revalidatingKeys = new Set<string>();

function buildCacheKey(req: Request): string {
  return path.join(req.originalUrl, "/").replace(/\\/g, "/");
}

function sendCached(res: Response, cached: unknown): Response {
  if (typeof cached === "object" && cached !== null) return res.json(cached);
  if (typeof cached === "string") return res.send(cached);

  return res.send(String(cached));
}

function storeEntry(key: string, body: unknown, freshTtlMs: number): void {
  const now = Date.now();
  const staleWindowMs = Math.min(freshTtlMs, SMART_CACHE.MAX_STALE_WINDOW_MS);
  const totalTtlMs = freshTtlMs + staleWindowMs;

  cache.set(
    key,
    {
      body,
      freshUntil: now + freshTtlMs,
      staleUntil: now + totalTtlMs,
      sizeBytes: estimateEntryBytes(body),
    },
    { ttl: totalTtlMs }
  );
}

function triggerBackgroundRevalidate(req: Request, key: string): void {
  const localPort = req.socket?.localPort;
  if (!localPort || revalidatingKeys.has(key)) return;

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
      // Gagal revalidate di background tidak memengaruhi client yang sudah menerima stale response
    })
    .finally(() => {
      clearTimeout(timer);
      revalidatingKeys.delete(key);
    });
}

/** Merekam response sukses ke Smart Cache tanpa mengubah isi yang dikirim ke client. */
function captureJsonResponse(res: Response, key: string, ttl: number): void {
  const originalJson = res.json.bind(res);

  res.json = (body: Payload) => {
    if (res.statusCode < 400 && body?.ok) {
      storeEntry(key, body, ttl);
    }

    return originalJson(body);
  };
}

function captureTextResponse(res: Response, key: string, ttl: number): void {
  const originalSend = res.send.bind(res);

  res.send = (body: unknown) => {
    if (res.statusCode < 400 && body !== undefined && body !== null) {
      storeEntry(key, body, ttl);
    }

    return originalSend(body as never);
  };
}

/**
 * Smart Cache di sisi server memakai LRU cache berbatas byte dengan dukungan
 * Stale-While-Revalidate (SWR) dan header `X-Cache` (`HIT | STALE | MISS | BYPASS`).
 * Nonaktif secara default sampai `ENABLE_ENDPOINT_CACHE=true`.
 *
 * @param ttl umur fresh cache dalam menit; memakai TTL default bila tidak diisi
 * @param responseType bentuk response yang di-cache
 * @param forceEnabled override boolean untuk pengujian
 */
export function serverCache(
  ttl?: number,
  responseType: ResponseType = "json",
  forceEnabled?: boolean
) {
  const enabled = forceEnabled ?? ENABLE_ENDPOINT_CACHE;

  if (!enabled) {
    return (_req: Request, res: Response, next: NextFunction) => {
      res.setHeader("X-Cache", "BYPASS");
      next();
    };
  }

  return (req: Request, res: Response, next: NextFunction) => {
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
    } else {
      captureTextResponse(res, key, resolvedTTL);
    }

    next();
  };
}

/**
 * Menetapkan header `Cache-Control` agar client ikut meng-cache response.
 *
 * @param maxAge umur cache dalam menit
 */
export function clientCache(maxAge: number = CLIENT_CACHE_MAX_AGE_MINUTES) {
  const maxAgeInSeconds = maxAge * 60;

  return (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("Cache-Control", `public, max-age=${maxAgeInSeconds}`);

    next();
  };
}
