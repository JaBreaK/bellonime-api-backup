const BASE = process.env.BASE_URL || "http://localhost:3001";
const TIMEOUT_MS = 20_000;

async function req(path, opts = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  const t0 = Date.now();
  try {
    const res = await fetch(`${BASE}${path}`, {
      ...opts,
      signal: ctrl.signal,
      headers: { "User-Agent": "Bellonime-Smoke-Test/1.0", ...opts.headers },
    });
    const ms = Date.now() - t0;
    const ct = res.headers.get("content-type") || "";
    const body = ct.includes("application/json") ? await res.json() : await res.text();
    return { path, status: res.status, ok: res.ok && body?.ok !== false, ms, headers: res.headers, body };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const checks = [
    "/health",
    "/view-data",
    "/otakudesu/home",
    "/otakudesu/genres",
    "/otakudesu/schedule",
    "/otakudesu/ongoing",
    "/otakudesu/completed",
    "/otakudesu/search?q=naruto",
    "/samehadaku/home",
    "/samehadaku/genres",
    "/samehadaku/schedule",
    "/samehadaku/recent",
    "/samehadaku/popular",
    "/samehadaku/search?q=naruto",
  ];

  let failed = 0;
  for (const path of checks) {
    const res = await req(path);
    const mark = res.ok ? "PASS" : "FAIL";
    console.log(`[${mark}] ${res.status} ${path} (${res.ms}ms) x-cache=${res.headers.get("x-cache") ?? "-"} req-id=${res.headers.get("x-request-id") ? "ok" : "missing"}`);
    if (!res.ok) failed += 1;
  }

  if (failed > 0) {
    console.error(`\n${failed} smoke check(s) failed.`);
    process.exit(1);
  }
  console.log(`\nAll ${checks.length} live smoke checks passed!`);
}

main();
