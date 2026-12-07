import { setResponseError } from "./error.js";
const VALID_ORDERS = ["title", "title-reverse", "update", "latest", "popular"];
const DEFAULT_ORDER = "title";
const DEFAULT_PAGE = 1;
const MAX_PAGE = 10_000;
const MAX_QUERY_LENGTH = 200;
const MAX_SLUG_LENGTH = 250;
const UNSAFE_SLUG_PATTERN = /[/\\]|\.\.|[\x00-\x1f\x7f]/;
function buildErrorMessage(key, validValues) {
    return `masukkan query parameter: ?${key}=${validValues.join("|")}`;
}
export function getOrderParam(req) {
    const { order } = req.query;
    if (order === undefined)
        return DEFAULT_ORDER;
    if (typeof order !== "string" || !VALID_ORDERS.includes(order)) {
        setResponseError(400, buildErrorMessage("order", VALID_ORDERS));
    }
    return order === "title-reverse" ? "titlereverse" : order;
}
export function getPageParam(req) {
    const rawPage = req.query.page;
    const errorMessage = buildErrorMessage("page", ["number +"]);
    if (rawPage === undefined)
        return DEFAULT_PAGE;
    if (typeof rawPage !== "string" || rawPage.trim() === "") {
        setResponseError(400, errorMessage);
    }
    const page = Number(rawPage);
    if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) {
        setResponseError(400, errorMessage);
    }
    return page;
}
export function getQParam(req) {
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
export function getUrlParam(req) {
    const { url } = req.query;
    if (typeof url !== "string" || url.trim().length === 0) {
        setResponseError(400, buildErrorMessage("url", ["string"]));
    }
    return url.trim();
}
export function getSafeSlugParam(req, name) {
    const raw = req.params[name];
    if (typeof raw !== "string" ||
        raw.trim().length === 0 ||
        raw.length > MAX_SLUG_LENGTH ||
        UNSAFE_SLUG_PATTERN.test(raw)) {
        setResponseError(400, `parameter ${name} tidak valid`);
    }
    return raw.trim();
}
