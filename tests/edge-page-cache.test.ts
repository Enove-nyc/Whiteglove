import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  EDGE_CACHE_REFRESH_HEADER,
  EDGE_CACHE_SECONDS,
  EDGE_CACHE_STALE_SECONDS,
  EDGE_CACHE_STORED_AT_HEADER,
  edgeCacheDebugHeaders,
  edgeCacheDecision,
  edgeCacheFreshness,
  edgeCacheKey,
  edgeCacheable,
  mustForcePrivate,
  parseEdgeCacheStoredAt,
  storedEdgeResponse,
  visitorEdgeHeaders,
  wantsEdgeDebugHeaders,
} from "@/lib/edge-page-cache";

/**
 * The edge copy of the pages every signed-out visitor sees alike
 * (the 10 ms free-plan limit, AGENTS.md). Each case here is a way a personal
 * page, or a page behind the password gate, could reach the wrong person.
 */
const req = (url: string, headers: Record<string, string> = {}, method = "GET") => ({
  method, url, headers: { get: (n: string) => ({ accept: "text/html,*/*", "user-agent": "Mozilla/5.0", ...headers } as Record<string, string>)[n.toLowerCase()] ?? null },
});

describe("what is served from the copy", () => {
  it("the public pages, keyed by deploy and by phone or desktop", () => {
    const key = edgeCacheKey(req("https://www.whitegloveitineraries.com/"), "v1");
    assert.equal(key, "https://www.whitegloveitineraries.com/?__edge=v1&__d=d");
    assert.match(edgeCacheKey(req("https://www.whitegloveitineraries.com/itinerary", { "user-agent": "iPhone Mobile" }), "v1")!, /__d=m$/);
    assert.notEqual(edgeCacheKey(req("https://www.whitegloveitineraries.com/about"), "v1"), edgeCacheKey(req("https://www.whitegloveitineraries.com/about"), "v2"));
  });
  it("includes /contact and /assistant for signed-out visitors with no query", () => {
    assert.ok(edgeCacheKey(req("https://www.whitegloveitineraries.com/contact"), "v1"));
    assert.ok(edgeCacheKey(req("https://www.whitegloveitineraries.com/assistant"), "v1"));
  });
  it("never for anybody carrying one of the site's cookies — signed in, admin, or past the password gate", () => {
    for (const cookie of ["white_glove_account=x", "a=1; white_glove_site_access=y", "white_glove_admin=z", "white_glove_google=q"]) {
      assert.equal(edgeCacheKey(req("https://www.whitegloveitineraries.com/", { cookie }), "v1"), null, cookie);
      assert.equal(edgeCacheKey(req("https://www.whitegloveitineraries.com/contact", { cookie }), "v1"), null, cookie);
      assert.equal(edgeCacheKey(req("https://www.whitegloveitineraries.com/assistant", { cookie }), "v1"), null, cookie);
    }
    assert.ok(edgeCacheKey(req("https://www.whitegloveitineraries.com/", { cookie: "_ga=1" }), "v1"));
  });
  it("never for a query string, another host, another method, Markdown or page data", () => {
    assert.equal(edgeCacheKey(req("https://www.whitegloveitineraries.com/book?type=cars"), "v1"), null);
    assert.equal(edgeCacheKey(req("https://www.whitegloveitineraries.com/?preview=abc"), "v1"), null);
    assert.equal(edgeCacheKey(req("https://www.whitegloveitineraries.com/assistant?ask=rome"), "v1"), null);
    assert.equal(edgeCacheKey(req("https://www.whitegloveitineraries.com/contact?reason=help"), "v1"), null);
    assert.equal(edgeCacheKey(req("https://www.whitegloveitineraries.com/contact?app=1"), "v1"), null);
    assert.equal(edgeCacheKey(req("https://admin.whitegloveitineraries.com/"), "v1"), null);
    assert.equal(edgeCacheKey(req("https://whiteglove.workers.dev/"), "v1"), null);
    assert.equal(edgeCacheKey(req("https://www.whitegloveitineraries.com/", {}, "POST"), "v1"), null);
    assert.equal(edgeCacheKey(req("https://www.whitegloveitineraries.com/", { accept: "text/markdown" }), "v1"), null);
    assert.equal(edgeCacheKey(req("https://www.whitegloveitineraries.com/", { accept: "text/x-component" }), "v1"), null);
    assert.equal(edgeCacheKey(req("https://www.whitegloveitineraries.com/app"), "v1"), null);
    assert.equal(edgeCacheKey(req("https://www.whitegloveitineraries.com/login"), "v1"), null);
    assert.equal(edgeCacheKey(req("https://www.whitegloveitineraries.com/account"), "v1"), null);
  });
  it("never for a background refresh, which must reach the app", () => {
    assert.equal(edgeCacheKey(req("https://www.whitegloveitineraries.com/", { [EDGE_CACHE_REFRESH_HEADER]: "1" }), "v1"), null);
    assert.equal(edgeCacheKey(req("https://www.whitegloveitineraries.com/contact", { [EDGE_CACHE_REFRESH_HEADER]: "1" }), "v1"), null);
  });
  it("is off when the deploy cannot be named", () => {
    assert.equal(edgeCacheKey(req("https://www.whitegloveitineraries.com/"), ""), null);
  });
});

describe("what is kept", () => {
  const res = (status: number, headers: Record<string, string>) => ({ status, headers: { get: (n: string) => headers[n.toLowerCase()] ?? null } });
  it("only a plain 200 HTML page with no cookie being set", () => {
    assert.equal(edgeCacheable(res(200, { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" })), true);
    assert.equal(edgeCacheable(res(307, { "content-type": "text/html" })), false);
    assert.equal(edgeCacheable(res(200, { "content-type": "text/html", "set-cookie": "a=b" })), false);
    assert.equal(edgeCacheable(res(200, { "content-type": "application/json" })), false);
  });
  it("the browser never keeps a copy of its own", () => {
    const worker = readFileSync("cloudflare-worker.ts", "utf8");
    assert.match(worker, /visitorEdgeHeaders/);
    assert.equal(visitorEdgeHeaders("fresh").cacheControl, "private, no-cache");
    assert.equal(visitorEdgeHeaders("stale").cacheControl, "private, no-cache");
  });
  it("keeps the copy for 24 hours and stamps when it was stored", async () => {
    const source = new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } });
    const storedAt = 1_700_000_000_000;
    const stored = storedEdgeResponse(source, storedAt);
    assert.equal(stored.headers.get("cache-control"), `public, max-age=${EDGE_CACHE_STALE_SECONDS}`);
    assert.equal(stored.headers.get(EDGE_CACHE_STORED_AT_HEADER), String(storedAt));
    assert.equal(parseEdgeCacheStoredAt(stored.headers), storedAt);
    // The original body is still readable by the visitor; the cache gets a clone.
    assert.equal(await source.text(), "<html></html>");
    assert.equal(await stored.text(), "<html></html>");
  });
});

describe("fresh, then stale, then the app", () => {
  const storedAt = 1_700_000_000_000;
  it("is fresh for five minutes, stale up to 24 hours, then expired", () => {
    assert.equal(EDGE_CACHE_SECONDS, 300);
    assert.equal(EDGE_CACHE_STALE_SECONDS, 86_400);
    assert.equal(edgeCacheFreshness(storedAt, storedAt), "fresh");
    assert.equal(edgeCacheFreshness(storedAt, storedAt + (EDGE_CACHE_SECONDS - 1) * 1000), "fresh");
    assert.equal(edgeCacheFreshness(storedAt, storedAt + EDGE_CACHE_SECONDS * 1000), "stale");
    assert.equal(edgeCacheFreshness(storedAt, storedAt + (EDGE_CACHE_STALE_SECONDS - 1) * 1000), "stale");
    assert.equal(edgeCacheFreshness(storedAt, storedAt + EDGE_CACHE_STALE_SECONDS * 1000), "expired");
    assert.equal(parseEdgeCacheStoredAt({ get: () => null }), null);
  });
  it("tells the visitor whether the copy was fresh or stale", () => {
    assert.equal(visitorEdgeHeaders("fresh").cacheStatus, "hit");
    assert.equal(visitorEdgeHeaders("stale").cacheStatus, "stale");
  });
  it("refreshes a stale copy through a separate Worker invocation", () => {
    const worker = readFileSync("cloudflare-worker.ts", "utf8");
    assert.match(worker, /WORKER_SELF_REFERENCE\.fetch\(request\.url/);
    assert.match(worker, /EDGE_CACHE_REFRESH_HEADER/);
    assert.match(worker, /refreshEdgeCache/);
    assert.match(worker, /freshness === "stale"/);
  });
});

const PREVIEW = "https://polish-edge-cache-stale-while-revalidate-whiteglove.whitegloveitineraries.workers.dev";
const hdrs = (h: Record<string, string>) => ({ get: (n: string) => h[n.toLowerCase()] ?? null });
const res = (h: Record<string, string>) => ({ headers: hdrs(h) });

describe("why a request is or is not served from the copy (debug headers)", () => {
  it("a workers.dev preview never uses the copy, and says every other rule passed", () => {
    for (const path of ["/", "/about", "/contact"]) {
      const d = edgeCacheDecision(req(`${PREVIEW}${path}`), "v1");
      assert.deepEqual(d, { key: null, reason: "host-not-public", eligible: true });
    }
  });
  it("on the real host an eligible request has a key and reason eligible", () => {
    const d = edgeCacheDecision(req("https://www.whitegloveitineraries.com/about"), "v1");
    assert.equal(d.reason, "eligible");
    assert.ok(d.key);
  });
  it("names the first rule that keeps a request out", () => {
    const www = "https://www.whitegloveitineraries.com";
    const reason = (r: ReturnType<typeof req>) => edgeCacheDecision(r, "v1");
    assert.deepEqual(reason(req(`${www}/`, {}, "POST")), { key: null, reason: "method", eligible: false });
    assert.equal(reason(req(`${www}/?x=1`)).reason, "query");
    assert.equal(reason(req(`${www}/app`)).reason, "path");
    assert.equal(reason(req(`${www}/`, { cookie: "white_glove_account=x" })).reason, "cookie");
    assert.equal(reason(req(`${www}/`, { accept: "application/json" })).reason, "accept");
    assert.equal(reason(req(`${www}/`, { [EDGE_CACHE_REFRESH_HEADER]: "1" })).reason, "refresh");
    assert.equal(edgeCacheDecision(req(`${www}/`), "").reason, "no-version");
  });
  it("a preview request with a cookie or query is not reported as eligible", () => {
    assert.deepEqual(edgeCacheDecision(req(`${PREVIEW}/`, { cookie: "white_glove_account=x" }), "v1"), { key: null, reason: "cookie", eligible: false });
    assert.equal(edgeCacheDecision(req(`${PREVIEW}/?x=1`), "v1").eligible, false);
  });
  it("debug headers are fixed words and echo nothing from the request", () => {
    assert.deepEqual(edgeCacheDebugHeaders("bypass", "host-not-public", true), { "x-edge-cache": "bypass", "x-edge-cache-reason": "host-not-public", "x-edge-cache-eligible": "yes" });
    assert.deepEqual(edgeCacheDebugHeaders("hit", "fresh"), { "x-edge-cache": "hit", "x-edge-cache-reason": "fresh" });
    assert.deepEqual(edgeCacheDebugHeaders("miss", "stored"), { "x-edge-cache": "miss", "x-edge-cache-reason": "stored" });
  });
  it("debug headers go on page answers, not API, static or socket answers", () => {
    assert.equal(wantsEdgeDebugHeaders(req(`${PREVIEW}/`), { status: 200 }), true);
    assert.equal(wantsEdgeDebugHeaders(req(`${PREVIEW}/api/health`), { status: 200 }), false);
    assert.equal(wantsEdgeDebugHeaders(req(`${PREVIEW}/_next/static/a.js`), { status: 200 }), false);
    assert.equal(wantsEdgeDebugHeaders(req(`${PREVIEW}/`), { status: 101 }), false);
    assert.equal(wantsEdgeDebugHeaders(req(`${PREVIEW}/`, {}, "POST"), { status: 200 }), false);
  });
});

describe("a personal page is never left cacheable", () => {
  const html = { "content-type": "text/html; charset=utf-8" };
  it("forces private when a signed-in page arrives with a public or missing cache-control", () => {
    const signedIn = req("https://www.whitegloveitineraries.com/", { cookie: "white_glove_account=x" });
    assert.equal(mustForcePrivate(signedIn, res(html)), true);
    assert.equal(mustForcePrivate(signedIn, res({ ...html, "cache-control": "public, max-age=300" })), true);
    assert.equal(mustForcePrivate(req("https://www.whitegloveitineraries.com/", { authorization: "Bearer t" }), res(html)), true);
    assert.equal(mustForcePrivate(req("https://www.whitegloveitineraries.com/"), res({ ...html, "set-cookie": "a=b" })), true);
  });
  it("leaves alone what is already private or no-store, non-HTML answers, and signed-out pages", () => {
    const signedIn = req("https://www.whitegloveitineraries.com/", { cookie: "white_glove_account=x" });
    assert.equal(mustForcePrivate(signedIn, res({ ...html, "cache-control": "private, no-cache, no-store, max-age=0, must-revalidate" })), false);
    assert.equal(mustForcePrivate(signedIn, res({ ...html, "cache-control": "no-store" })), false);
    assert.equal(mustForcePrivate(signedIn, res({ "content-type": "image/png", "cache-control": "public, max-age=3600" })), false);
    assert.equal(mustForcePrivate(req("https://www.whitegloveitineraries.com/"), res({ ...html, "cache-control": "public, max-age=60" })), false);
  });
  it("a signed-in page is never stored: the key is null for any site cookie", () => {
    assert.equal(edgeCacheKey(req("https://www.whitegloveitineraries.com/", { cookie: "white_glove_admin=z" }), "v1"), null);
  });
});
