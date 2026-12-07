import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  getOrderParam,
  getPageParam,
  getQParam,
  getSafeSlugParam,
  getUrlParam,
} from "../dist/helpers/queryParams.js";
import AnimeScraper from "../dist/scrapers/AnimeScraper.js";
import OtakudesuParser from "../dist/anims/otakudesu/parsers/OtakudesuParser.js";
import SamehadakuParser from "../dist/anims/samehadaku/parsers/SamehadakuParser.js";
import rateLimitMiddleware from "../dist/middlewares/rateLimit.js";
import { serverCache } from "../dist/middlewares/cache.js";
import { cache } from "../dist/libs/lruCache.js";
import securityHeaders from "../dist/middlewares/security.js";

class TestScraper extends AnimeScraper {
  slug(url) {
    return this.generateSlug(url);
  }
  camel(v) {
    return this.toCamelCase(v);
  }
  encode(v) {
    return this.enrawr(v);
  }
  decode(v) {
    return this.derawr(v);
  }
  iframe(html) {
    return this.generateSrcFromIframeTag(html);
  }
  href(...parts) {
    return this.generateHref(...parts);
  }
}

function createMockRes() {
  const headers = new Map();
  let statusCode = 200;
  let body = null;
  return {
    get statusCode() {
      return statusCode;
    },
    set statusCode(code) {
      statusCode = code;
    },
    locals: {},
    setHeader(k, v) {
      headers.set(k.toLowerCase(), v);
    },
    getHeader(k) {
      return headers.get(k.toLowerCase());
    },
    removeHeader(k) {
      headers.delete(k.toLowerCase());
    },
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      body = payload;
      return this;
    },
    send(payload) {
      body = payload;
      return this;
    },
    _headers: headers,
    _body: () => body,
  };
}

describe("queryParams validation", () => {
  it("accepts valid page and defaults to 1", () => {
    assert.equal(getPageParam({ query: {} }), 1);
    assert.equal(getPageParam({ query: { page: "5" } }), 5);
  });

  it("rejects float, empty, zero, negative, or huge page", () => {
    for (const bad of ["", "   ", "0", "-3", "1.5", "abc", "10001"]) {
      assert.throws(() => getPageParam({ query: { page: bad } }), { status: 400 });
    }
  });

  it("validates order query", () => {
    assert.equal(getOrderParam({ query: {} }), "title");
    assert.equal(getOrderParam({ query: { order: "title-reverse" } }), "titlereverse");
    assert.throws(() => getOrderParam({ query: { order: "invalid" } }), { status: 400 });
  });

  it("validates search q query", () => {
    assert.equal(getQParam({ query: { q: "  one piece  " } }), "one piece");
    assert.throws(() => getQParam({ query: {} }), { status: 400 });
    assert.throws(() => getQParam({ query: { q: "   " } }), { status: 400 });
    assert.throws(() => getQParam({ query: { q: "a".repeat(201) } }), { status: 400 });
  });

  it("validates url query", () => {
    assert.equal(getUrlParam({ query: { url: "https://api.wibufile.com/v1" } }), "https://api.wibufile.com/v1");
    assert.throws(() => getUrlParam({ query: {} }), { status: 400 });
  });

  it("rejects path traversal and unsafe chars in route slugs", () => {
    assert.equal(getSafeSlugParam({ params: { animeId: "naruto-sub-indo" } }, "animeId"), "naruto-sub-indo");
    for (const bad of ["", "..", "foo..bar", "a/b", "a\\b", "foo\x00bar"]) {
      assert.throws(() => getSafeSlugParam({ params: { animeId: bad } }, "animeId"), {
        status: 400,
      });
    }
  });
});

describe("AnimeScraper utilities", () => {
  const scraper = new TestScraper("https://example.com/", "/demo");

  it("extracts slug cleanly", () => {
    assert.equal(scraper.slug("https://example.com/anime/one-piece///"), "one-piece");
    assert.equal(scraper.slug(""), "");
  });

  it("normalizes camelCase labels", () => {
    assert.equal(scraper.camel("Total Episode:"), "totalEpisode");
    assert.equal(scraper.camel("Tanggal Rilis"), "tanggalRilis");
  });

  it("round-trips enrawr / derawr cipher", () => {
    const raw = "55828-5-schtml-589706de9b";
    assert.equal(scraper.decode(scraper.encode(raw)), raw);
  });

  it("extracts iframe src for both double and single quotes", () => {
    assert.equal(scraper.iframe('<iframe src="https://vid.test/embed/1"></iframe>'), "https://vid.test/embed/1");
    assert.equal(scraper.iframe("<iframe src='https://vid.test/embed/2'></iframe>"), "https://vid.test/embed/2");
    assert.equal(scraper.iframe("<div>no iframe</div>"), "No iframe found");
  });

  it("builds fast-path href correctly", () => {
    assert.equal(scraper.href("anime", "naruto"), "/demo/anime/naruto");
    assert.equal(scraper.href("ongoing"), "/demo/ongoing");
  });
});

describe("Parser security & input guards", () => {
  it("blocks SSRF domains in SamehadakuParser.parseWibuFile", () => {
    const parser = new SamehadakuParser("https://v2.samehadaku.how/", "/samehadaku");
    assert.throws(() => parser.parseWibuFile("http://127.0.0.1:3001/health"), { status: 400 });
    assert.throws(() => parser.parseWibuFile("https://example.com/video"), { status: 400 });
    assert.throws(() => parser.parseWibuFile("file:///etc/passwd"), { status: 400 });
    assert.throws(() => parser.parseWibuFile("not-a-url"), { status: 400 });
  });

  it("rejects malformed serverId with 400 before hitting upstream", async () => {
    const ota = new OtakudesuParser("https://otakudesu.blog/", "/otakudesu");
    const same = new SamehadakuParser("https://v2.samehadaku.how/", "/samehadaku");

    await assert.rejects(() => ota.parseServerUrl("invalid"), { status: 400 });
    await assert.rejects(() => same.parseServerUrl("invalid", "http://localhost:3001"), {
      status: 400,
    });
  });
});

describe("Middlewares: security, rateLimit, smartCache", () => {
  beforeEach(() => {
    cache.clear();
  });

  it("attaches security headers", () => {
    const mw = securityHeaders();
    const res = createMockRes();
    let called = false;
    mw({}, res, () => {
      called = true;
    });
    assert.equal(called, true);
    assert.equal(res.getHeader("x-content-type-options"), "nosniff");
    assert.equal(res.getHeader("x-frame-options"), "DENY");
  });

  it("enforces per-IP rate limit and skips /health", () => {
    const mw = rateLimitMiddleware({ maxRequests: 2, windowMs: 10_000 });
    const req = { ip: "10.0.0.1", path: "/otakudesu/home", socket: {} };

    for (let i = 1; i <= 2; i++) {
      const res = createMockRes();
      let passed = false;
      mw(req, res, () => {
        passed = true;
      });
      assert.equal(passed, true);
      assert.equal(res.getHeader("ratelimit-remaining"), String(2 - i));
    }

    // 3rd request blocked with 429
    const blockedRes = createMockRes();
    let blockedPassed = false;
    mw(req, blockedRes, () => {
      blockedPassed = true;
    });
    assert.equal(blockedPassed, false);
    assert.equal(blockedRes.statusCode, 429);
    assert.ok(blockedRes.getHeader("retry-after"));

    // /health is skipped even after limit exceeded
    const healthRes = createMockRes();
    let healthPassed = false;
    mw({ ip: "10.0.0.1", path: "/health", socket: {} }, healthRes, () => {
      healthPassed = true;
    });
    assert.equal(healthPassed, true);
  });

  it("sets X-Cache: BYPASS when cache disabled", () => {
    const mw = serverCache(10, "json", false);
    const res = createMockRes();
    let called = false;
    mw({ originalUrl: "/test", headers: {} }, res, () => {
      called = true;
    });
    assert.equal(called, true);
    assert.equal(res.getHeader("x-cache"), "BYPASS");
  });

  it("handles MISS -> HIT -> STALE when Smart Cache enabled", () => {
    const mw = serverCache(1, "json", true);
    const req = { originalUrl: "/otakudesu/home", headers: {}, socket: {} };

    // 1. MISS
    const res1 = createMockRes();
    mw(req, res1, () => {
      res1.json({ ok: true, data: { v: 1 } });
    });
    assert.equal(res1.getHeader("x-cache"), "MISS");
    assert.deepEqual(res1._body(), { ok: true, data: { v: 1 } });

    // 2. HIT
    const res2 = createMockRes();
    let hitCalledNext = false;
    mw(req, res2, () => {
      hitCalledNext = true;
    });
    assert.equal(hitCalledNext, false);
    assert.equal(res2.getHeader("x-cache"), "HIT");
    assert.deepEqual(res2._body(), { ok: true, data: { v: 1 } });

    // 3. Simulate fresh window expired -> STALE
    const key = "/otakudesu/home/";
    const existing = cache.get(key);
    assert.ok(existing);
    existing.freshUntil = Date.now() - 1;
    existing.staleUntil = Date.now() + 60_000;

    const res3 = createMockRes();
    mw(req, res3, () => {});
    assert.equal(res3.getHeader("x-cache"), "STALE");
    assert.deepEqual(res3._body(), { ok: true, data: { v: 1 } });
  });
});
