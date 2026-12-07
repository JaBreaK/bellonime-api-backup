import path from "path";
import { load } from "cheerio";
import animeConfig from "../configs/animeConfig.js";
import { ERROR_MESSAGE, NO_IFRAME_FOUND } from "../configs/constants.js";
import { setResponseError } from "../helpers/error.js";
import { belloFetch } from "../services/dataFetcher.js";
const CIPHER_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const CIPHER_SHIFT = 5;
const IFRAME_SRC_PATTERN = /<iframe[^>]+src=["']([^"']+)["']/i;
const TRAILING_SLASHES_PATTERN = /\/+$/;
function buildShiftMap(shift) {
    const map = new Map();
    const len = CIPHER_ALPHABET.length;
    for (let i = 0; i < len; i++) {
        map.set(CIPHER_ALPHABET[i], CIPHER_ALPHABET[(i + shift + len) % len]);
    }
    return map;
}
const ENCODE_MAP = buildShiftMap(CIPHER_SHIFT);
const DECODE_MAP = buildShiftMap(-CIPHER_SHIFT);
const CHEERIO_FAST_OPTIONS = { _useHtmlParser2: true };
export default class AnimeScraper {
    baseUrl;
    baseUrlPath;
    useCookie;
    constructor(baseUrl, baseUrlPath, useCookie = false) {
        this.baseUrl = AnimeScraper.stripTrailingSlashes(baseUrl);
        this.baseUrlPath = this.joinUrlPath([baseUrlPath]);
        this.useCookie = useCookie;
    }
    static stripTrailingSlashes(value) {
        return value.replace(TRAILING_SLASHES_PATTERN, "");
    }
    deepCopy(value) {
        return structuredClone(value);
    }
    joinUrlPath(paths) {
        const urlPath = path.join("/", ...paths).replace(/\\/g, "/");
        return AnimeScraper.stripTrailingSlashes(urlPath);
    }
    joinBaseUrl(baseUrl, urlOrPath) {
        if (!urlOrPath)
            return baseUrl;
        if (urlOrPath.startsWith(baseUrl))
            return urlOrPath;
        if (urlOrPath.includes(baseUrl)) {
            return baseUrl + urlOrPath.replace(baseUrl, "");
        }
        if (urlOrPath.startsWith("/")) {
            return baseUrl + urlOrPath;
        }
        return baseUrl;
    }
    str(value) {
        return value?.trim() || "";
    }
    num(value) {
        return Number(value?.trim()) || null;
    }
    generateSlug(url) {
        if (typeof url !== "string" || !url)
            return "";
        const trimmed = AnimeScraper.stripTrailingSlashes(url.trim());
        const lastSlash = trimmed.lastIndexOf("/");
        return (lastSlash === -1 ? trimmed : trimmed.slice(lastSlash + 1)).trim();
    }
    generateSourceUrl(urlOrPath) {
        if (!animeConfig.response.sourceUrl)
            return undefined;
        return this.joinBaseUrl(this.baseUrl, urlOrPath);
    }
    generateHref(...paths) {
        if (!animeConfig.response.href)
            return undefined;
        if (paths.length === 1) {
            const p = paths[0];
            if (p && p[0] !== "/" && p[p.length - 1] !== "/" && !p.includes("\\")) {
                return `${this.baseUrlPath}/${p}`;
            }
        }
        else if (paths.length === 2) {
            const [a, b] = paths;
            if (a &&
                b &&
                a[0] !== "/" &&
                a[a.length - 1] !== "/" &&
                b[0] !== "/" &&
                b[b.length - 1] !== "/" &&
                !a.includes("\\") &&
                !b.includes("\\")) {
                return `${this.baseUrlPath}/${a}/${b}`;
            }
        }
        return this.joinUrlPath([this.baseUrlPath, ...paths]);
    }
    generateSrcFromIframeTag(html) {
        return html?.match(IFRAME_SRC_PATTERN)?.[1] ?? NO_IFRAME_FOUND;
    }
    toCamelCase(value) {
        const cleaned = value.replace(/[!@#$%^&*:]/g, "").trim();
        if (!cleaned)
            return "";
        return cleaned
            .split(/\s+/)
            .map((word, index) => index === 0 ? word.toLowerCase() : `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
            .join("");
    }
    checkEmptyData(isEmpty) {
        if (isEmpty)
            setResponseError(404, ERROR_MESSAGE.NOT_FOUND_DATA);
    }
    static mapCharacters(input, map) {
        let output = "";
        for (let i = 0; i < input.length; i++) {
            const char = input[i];
            output += map.get(char) ?? char;
        }
        return output;
    }
    enrawr(input) {
        return AnimeScraper.mapCharacters(input, ENCODE_MAP);
    }
    derawr(input) {
        return AnimeScraper.mapCharacters(input, DECODE_MAP);
    }
    async scrape(props, parser) {
        const targetPath = this.joinUrlPath([props.path]);
        const html = await belloFetch(this.baseUrl + targetPath, this.baseUrl, {
            method: "GET",
            responseType: "text",
            ...props.requestOptions,
        }, this.useCookie);
        return parser(load(html, CHEERIO_FAST_OPTIONS), this.deepCopy(props.initialData), html);
    }
}
