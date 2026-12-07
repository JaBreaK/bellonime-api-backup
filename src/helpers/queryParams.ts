import type { Request } from "express";

import { setResponseError } from "./error.js";

const VALID_ORDERS = ["title", "title-reverse", "update", "latest", "popular"] as const;
const DEFAULT_ORDER = "title";
const DEFAULT_PAGE = 1;
const MAX_PAGE = 10_000;
const MAX_QUERY_LENGTH = 200;
const MAX_SLUG_LENGTH = 250;
const UNSAFE_SLUG_PATTERN = /[/\\]|\.\.|[\x00-\x1f\x7f]/;

function buildErrorMessage(key: string, validValues: readonly string[]): string {
  return `masukkan query parameter: ?${key}=${validValues.join("|")}`;
}

/** Query `?order=`; nilai tidak valid menghasilkan 400. */
export function getOrderParam(req: Request): string {
  const { order } = req.query;

  if (order === undefined) return DEFAULT_ORDER;

  if (typeof order !== "string" || !VALID_ORDERS.includes(order as (typeof VALID_ORDERS)[number])) {
    setResponseError(400, buildErrorMessage("order", VALID_ORDERS));
  }

  return order === "title-reverse" ? "titlereverse" : order;
}

/** Query `?page=`; harus berupa bilangan bulat positif dalam batas wajar. */
export function getPageParam(req: Request): number {
  const rawPage = req.query.page;
  const errorMessage = buildErrorMessage("page", ["number +"]);

  if (rawPage === undefined) return DEFAULT_PAGE;

  if (typeof rawPage !== "string" || rawPage.trim() === "") {
    setResponseError(400, errorMessage);
  }

  const page = Number(rawPage);

  if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) {
    setResponseError(400, errorMessage);
  }

  return page;
}

/** Query `?q=`; wajib berupa string tidak kosong. */
export function getQParam(req: Request): string {
  const { q } = req.query;

  if (typeof q !== "string" || q.trim().length === 0) {
    setResponseError(400, buildErrorMessage("q", ["string"]));
  }

  const trimmed = q.trim();
  if (trimmed.length > MAX_QUERY_LENGTH) {
    setResponseError(400, `query parameter ?q maksimal ${MAX_QUERY_LENGTH} karakter`);
  }

  return trimmed;
}

/** Query `?url=`; wajib ada dan berupa string tidak kosong. */
export function getUrlParam(req: Request): string {
  const { url } = req.query;

  if (typeof url !== "string" || url.trim().length === 0) {
    setResponseError(400, buildErrorMessage("url", ["string"]));
  }

  return url.trim();
}

/** Route param slug (`animeId`, `episodeId`, dll.); menolak path traversal dan karakter kontrol. */
export function getSafeSlugParam(req: Request, name: string): string {
  const raw = req.params[name];

  if (
    typeof raw !== "string" ||
    raw.trim().length === 0 ||
    raw.length > MAX_SLUG_LENGTH ||
    UNSAFE_SLUG_PATTERN.test(raw)
  ) {
    setResponseError(400, `parameter ${name} tidak valid`);
  }

  return raw.trim();
}
