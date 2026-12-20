import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  cacheKey,
  changedSinceBuild,
  choosePrerendered,
  forgetPrerenderedManifest,
  forgetPrerenderedTagMemory,
  hostMayUsePrerendered,
  pastRefreshWindow,
  prerenderedHeaders,
  servePrerendered,
  type PrerenderedManifest,
} from "@/lib/prerendered-front";
import { forgetEdgeLockCache } from "@/lib/edge-lock";
import { writePrerenderedAssets } from "../scripts/prerendered-assets";
import { computeCacheBustingSearchParam, computeLegacyCacheBustingSearchParam } from "next/dist/shared/lib/router/utils/cache-busting-search-param";

/**
 * The prerendered public pages answered from the static assets without Next
 * (free plan, 10 ms of CPU). Every "null" below is somebody the middleware
 * would NOT hand the prerendered twin to, so the Worker must not either.
 */
const WWW = "https://www.whitegloveitineraries.com";
const PREVIEW = "https://web-static-free-plan-whiteglove.whitegloveitineraries.workers.dev";
const req = (url: string, headers: Record<string, string> = {}, method = "GET") => ({
  method,
  url,
  headers: { get: (n: string) => headers[n.toLowerCase()] ?? null },
});
const MANIFEST: PrerenderedManifest = {
  buildId: "B1",
  builtAt: 1_000,
  pages: {
    "/static-variant": { tags: ["_N_T_/layout", "_N_T_/static-variant"], segments: ["/_tree", "/_full", "/static-variant/__PAGE__"] },
    "/static-variant/privacy": { tags: ["_N_T_/layout", "_N_T_/static-variant/privacy"], segments: ["/_tree", "/static-variant/privacy/__PAGE__"] },
    "/static-variant/app": { tags: ["_N_T_/layout"], segments: ["/_tree"] },
  },
};
const SEG = (segment: string) => ({ rsc: "1", "next-router-prefetch": "1", "next-router-segment-prefetch": segment });

let savedCodes: string | undefined;
beforeEach(() => { savedCodes = process.env.WGI_TRAVELER_CODES; delete process.env.WGI_TRAVELER_CODES; });
afterEach(() => { if (savedCodes === undefined) delete process.env.WGI_TRAVELER_CODES; else process.env.WGI_TRAVELER_CODES = savedCodes; });

describe("which requests get the prerendered copy", () => {
  it("a signed-out visit to a public page on www or a preview: the page's HTML", () => {
    assert.deepEqual(choosePrerendered(req(`${WWW}/`), MANIFEST), { kind: "html", route: "/static-variant", asset: "/_wg-prerendered/static-variant.html" });
    assert.deepEqual(choosePrerendered(req(`${PREVIEW}/privacy`), MANIFEST), { kind: "html", route: "/static-variant/privacy", asset: "/_wg-prerendered/static-variant/privacy.html" });
    assert.equal(choosePrerendered(req(`${WWW}/privacy`, {}, "HEAD"), MANIFEST)?.kind, "html");
  });
  it("a router segment prefetch the build wrote: that file", () => {
    assert.deepEqual(choosePrerendered(req(`${WWW}/privacy?_rsc=abc`, SEG("/static-variant/privacy/__PAGE__")), MANIFEST), {
      kind: "segment", route: "/static-variant/privacy", segment: "/static-variant/privacy/__PAGE__", asset: "/_wg-prerendered/static-variant/privacy.segments/static-variant/privacy/__PAGE__.segment.rsc",
    });
    assert.equal(choosePrerendered(req(`${WWW}/?_rsc=abc`, SEG("/_tree")), MANIFEST)?.kind, "segment");
  });
  it("never: a segment the build did not write, a full navigation, or _rsc without the header", () => {
    assert.equal(choosePrerendered(req(`${WWW}/privacy?_rsc=abc`, SEG("/static-variant/privacy/other")), MANIFEST), null);
    assert.equal(choosePrerendered(req(`${WWW}/privacy?_rsc=abc`, { rsc: "1" }), MANIFEST), null, "a navigation is rendered by Next");
    assert.equal(choosePrerendered(req(`${WWW}/privacy?_rsc=abc`, { rsc: "1", "next-router-prefetch": "1" }), MANIFEST), null);
    assert.equal(choosePrerendered(req(`${WWW}/privacy?_rsc=abc`), MANIFEST), null);
  });
  it("never: anybody with one of the site's cookies, a query string, or not GET/HEAD", () => {
    assert.equal(choosePrerendered(req(`${WWW}/`, { cookie: "white_glove_account=x" }), MANIFEST), null, "signed in: the home page sends them to their trips");
    assert.equal(choosePrerendered(req(`${WWW}/privacy`, { cookie: "white_glove_site_access=x" }), MANIFEST), null);
    assert.equal(choosePrerendered(req(`${WWW}/privacy?app=1`), MANIFEST), null, "the in-app privacy page");
    assert.equal(choosePrerendered(req(`${WWW}/?to=Rome`), MANIFEST), null, "a prefilled search");
    assert.equal(choosePrerendered(req(`${WWW}/privacy`, {}, "POST"), MANIFEST), null);
  });
  it("never: the bare domain, the booking, app or admin host, the kosher site", () => {
    for (const host of ["https://whitegloveitineraries.com", "https://book.whitegloveitineraries.com", "https://app.whitegloveitineraries.com", "https://www.whiteglovekoshertravel.com", "https://admin.whitegloveitineraries.com"]) {
      assert.equal(choosePrerendered(req(`${host}/privacy`), MANIFEST), null, host);
    }
    assert.equal(hostMayUsePrerendered("x-whiteglove.whitegloveitineraries.workers.dev", { PRIVATE_BOOKING_PREVIEW_HOST: "x-whiteglove.whitegloveitineraries.workers.dev" }), false, "the booking preview host");
    assert.equal(hostMayUsePrerendered("admin.example.workers.dev", { ADMIN_HOST: "admin.example.workers.dev" }), false, "a configured admin host");
  });
  it("never on '/': the Android app (it goes to /app) or a request for Markdown", () => {
    assert.equal(choosePrerendered(req(`${WWW}/`, { "x-requested-with": "com.whitegloveitineraries.app" }), MANIFEST), null);
    assert.equal(choosePrerendered(req(`${WWW}/`, { accept: "text/markdown" }), MANIFEST), null);
    assert.equal(choosePrerendered(req(`${WWW}/`, { accept: "text/html,*/*" }), MANIFEST)?.kind, "html");
  });
  it("never: a link followed inside the owner's Kosher Travel archive", () => {
    assert.equal(choosePrerendered(req(`${WWW}/privacy`, { referer: `${WWW}/site/kosher`, host: "www.whitegloveitineraries.com" }), MANIFEST), null);
    assert.equal(choosePrerendered(req(`${WWW}/privacy`, { referer: "https://www.google.com/site/x", host: "www.whitegloveitineraries.com" }), MANIFEST)?.kind, "html", "another site's /site path steers nothing");
  });
  it("/app follows the twin rule: off while personal codes are on (production has WGI_TRAVELER_CODES=1)", () => {
    assert.equal(choosePrerendered(req(`${WWW}/app`), MANIFEST)?.kind, "html");
    process.env.WGI_TRAVELER_CODES = "1";
    assert.equal(choosePrerendered(req(`${WWW}/app`), MANIFEST), null);
  });
  it("a page the build did not copy goes to the app", () => {
    assert.equal(choosePrerendered(req(`${WWW}/terms`), MANIFEST), null);
    assert.equal(choosePrerendered(req(`${WWW}/itinerary`), MANIFEST), null);
  });
});

describe("an edit in the admin still shows (the D1 tag cache, as OpenNext reads it)", () => {
  beforeEach(() => forgetPrerenderedTagMemory());
  const db = (rows: unknown[][] | Error) => ({
    calls: 0,
    prepare(sql: string) {
      assert.match(sql, /SELECT tag, revalidatedAt, expire FROM revalidations WHERE tag IN/);
      // eslint-disable-next-line @typescript-eslint/no-this-alias
      const self = this;
      return { bind: (...keys: unknown[]) => ({ raw: async () => { self.calls++; assert.ok(keys.every((k) => String(k).startsWith("B1/"))); if (rows instanceof Error) throw rows; return rows; } }) };
    },
  });
  const page = MANIFEST.pages["/static-variant/privacy"];
  it("no D1 (a preview) or no tags: nothing has changed", async () => {
    assert.equal(await changedSinceBuild(undefined, MANIFEST, page), false);
  });
  it("a tag marked after the build sends the page to the app; one marked before does not", async () => {
    assert.equal(await changedSinceBuild(db([[cacheKey("B1", "_N_T_/static-variant/privacy"), 2_000, null]]), MANIFEST, page, 5_000), true);
    forgetPrerenderedTagMemory();
    assert.equal(await changedSinceBuild(db([[cacheKey("B1", "_N_T_/static-variant/privacy"), 500, null]]), MANIFEST, page, 5_000), false);
    forgetPrerenderedTagMemory();
    assert.equal(await changedSinceBuild(db([[cacheKey("B1", "_N_T_/layout"), 2_000, null]]), MANIFEST, page, 5_000), true, "revalidatePath('/', 'layout') marks every page");
  });
  it("an expiry counts once it has passed, like OpenNext", async () => {
    assert.equal(await changedSinceBuild(db([[cacheKey("B1", "_N_T_/layout"), 2_000, 9_000]]), MANIFEST, page, 5_000), false);
    forgetPrerenderedTagMemory();
    assert.equal(await changedSinceBuild(db([[cacheKey("B1", "_N_T_/layout"), 2_000, 4_000]]), MANIFEST, page, 5_000), true);
  });
  it("one query per 30 seconds per isolate, and a failed read means 'changed'", async () => {
    const d = db([]);
    await changedSinceBuild(d, MANIFEST, page, 10_000);
    await changedSinceBuild(d, MANIFEST, page, 20_000);
    assert.equal(d.calls, 1);
    await changedSinceBuild(d, MANIFEST, page, 41_000);
    assert.equal(d.calls, 2);
    forgetPrerenderedTagMemory();
    assert.equal(await changedSinceBuild(db(new Error("down")), MANIFEST, page, 5_000), true);
  });
  it("a timed copy (production /about, /privacy, /contact, /terms) is served only inside Next's window", () => {
    const timed = { tags: ["_N_T_/layout", "published-pages", "db-content"], segments: [], revalidate: 21_600 };
    assert.equal(pastRefreshWindow(MANIFEST, page, 1e15), false, "built once for good: never");
    assert.equal(pastRefreshWindow(MANIFEST, timed, 1_000 + 21_600_000 - 1), false);
    assert.equal(pastRefreshWindow(MANIFEST, timed, 1_000 + 21_600_000), true);
    assert.equal(pastRefreshWindow(MANIFEST, { ...timed, revalidate: 0 }, 1_000), true, "nonsense never serves");
  });
  it("a timed copy goes to the app once an admin save marks its data tag", async () => {
    const timed = { tags: ["_N_T_/layout", "published-pages", "db-content"], segments: [], revalidate: 21_600 };
    const manifest = { ...MANIFEST, pages: { ...MANIFEST.pages, "/static-variant/about": timed } };
    assert.equal(await changedSinceBuild(db([[cacheKey("B1", "published-pages"), 2_000, null]]), manifest, timed, 5_000), true);
    forgetPrerenderedTagMemory();
    assert.equal(await changedSinceBuild(db([[cacheKey("B1", "db-content"), 3_000, 3_000]]), manifest, timed, 5_000), true, "bustLocalTag expires db-content now");
  });
  it("the key is OpenNext's: build id, slash, tag", () => {
    assert.equal(cacheKey("B1", "_N_T_/layout"), "B1/_N_T_/layout");
    assert.equal(cacheKey("B1", "/x"), "B1/x");
  });
});

describe("the answer looks like Next's", () => {
  it("HTML: the site headers, private caching, prerender markers; '/' varies on Accept", () => {
    const h = prerenderedHeaders({ kind: "html", route: "/static-variant", asset: "x" }, "/");
    assert.equal(h.get("content-type"), "text/html; charset=utf-8");
    assert.equal(h.get("cache-control"), "private, no-cache, max-age=0, must-revalidate");
    assert.equal(h.get("vary"), "Accept");
    assert.equal(h.get("x-nextjs-prerender"), "1");
    assert.equal(h.get("x-frame-options"), "SAMEORIGIN");
    assert.match(h.get("content-security-policy") ?? "", /default-src 'self'/);
    assert.equal(prerenderedHeaders({ kind: "html", route: "/static-variant/privacy", asset: "x" }, "/privacy").get("vary"), "rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch");
  });
  it("a segment: text/x-component and the rewritten path, as the router expects", () => {
    const h = prerenderedHeaders({ kind: "segment", route: "/static-variant/privacy", segment: "/_tree", asset: "x" }, "/privacy");
    assert.equal(h.get("content-type"), "text/x-component");
    assert.equal(h.get("x-nextjs-rewritten-path"), "/static-variant/privacy");
    assert.equal(h.get("x-nextjs-postponed"), "2");
  });
});

describe("serving, end to end with fake assets", () => {
  const files: Record<string, string> = {
    "/_wg-prerendered/manifest.json": JSON.stringify(MANIFEST),
    "/_wg-prerendered/static-variant/privacy.html": "<html>privacy</html>",
    "/_wg-prerendered/static-variant/privacy.segments/_tree.segment.rsc": "tree",
  };
  // Like Cloudflare's html handling: "/x.html" redirects to "/x", and "/x" serves "x.html".
  const ASSETS = { fetch: async (r: Request | string) => {
    const p = new URL(typeof r === "string" ? r : r.url).pathname;
    if (p.endsWith(".html")) return new Response(null, { status: 307, headers: { location: p.slice(0, -5) } });
    const file = p in files ? p : `${p}.html` in files ? `${p}.html` : null;
    return file ? new Response(files[file], { headers: { etag: '"e1"' } }) : new Response("nope", { status: 404 });
  } };
  let lock: string | undefined;
  beforeEach(() => { forgetPrerenderedManifest(); forgetPrerenderedTagMemory(); forgetEdgeLockCache(); lock = process.env.SITE_LOCK_ENABLED; delete process.env.SITE_LOCK_ENABLED; });
  afterEach(() => { if (lock === undefined) delete process.env.SITE_LOCK_ENABLED; else process.env.SITE_LOCK_ENABLED = lock; });
  it("answers the page and its prefetch from the assets", async () => {
    const page = await servePrerendered(new Request(`${WWW}/privacy`), { ASSETS });
    assert.equal(page?.status, 200);
    assert.equal(await page?.text(), "<html>privacy</html>");
    assert.equal(page?.headers.get("etag"), '"e1"');
    const rsc = await computeCacheBustingSearchParam("1", "/_tree", undefined, undefined);
    const seg = await servePrerendered(new Request(`${WWW}/privacy?_rsc=${rsc}`, { headers: SEG("/_tree") }), { ASSETS });
    assert.equal(await seg?.text(), "tree");
  });
  it("a prefetch whose _rsc does not match its headers is Next's (it redirects)", async () => {
    assert.equal(await servePrerendered(new Request(`${WWW}/privacy?_rsc=wrong`, { headers: SEG("/_tree") }), { ASSETS }), null);
    const legacy = computeLegacyCacheBustingSearchParam("1", "/_tree", undefined, undefined);
    assert.equal(await (await servePrerendered(new Request(`${WWW}/privacy?_rsc=${legacy}`, { headers: SEG("/_tree") }), { ASSETS }))?.text(), "tree");
  });
  it("lets the app answer: a locked site, a missing file, no assets, no manifest", async () => {
    process.env.SITE_LOCK_ENABLED = "true";
    assert.equal(await servePrerendered(new Request(`${WWW}/privacy`), { ASSETS }), null, "the lock redirect is the app's");
    delete process.env.SITE_LOCK_ENABLED;
    assert.equal(await servePrerendered(new Request(`${WWW}/`), { ASSETS }), null, "no file for '/' in this fake");
    assert.equal(await servePrerendered(new Request(`${WWW}/privacy`), {}), null);
    forgetPrerenderedManifest();
    assert.equal(await servePrerendered(new Request(`${WWW}/privacy`), { ASSETS: { fetch: async () => new Response("", { status: 404 }) } }), null);
  });
  it("a timed copy past its window is the app's", async () => {
    const files2 = { ...files, "/_wg-prerendered/manifest.json": JSON.stringify({ ...MANIFEST, builtAt: Date.now() - 7 * 3600_000, pages: { "/static-variant/privacy": { ...MANIFEST.pages["/static-variant/privacy"], revalidate: 21_600 } } }) };
    const assets2 = { fetch: async (r: Request | string) => {
      const p = new URL(typeof r === "string" ? r : r.url).pathname;
      const file = p in files2 ? p : `${p}.html` in files2 ? `${p}.html` : null;
      return file ? new Response(files2[file as keyof typeof files2]) : new Response("nope", { status: 404 });
    } };
    assert.equal(await servePrerendered(new Request(`${WWW}/privacy`), { ASSETS: assets2 }), null);
    forgetPrerenderedManifest();
    const fresh = { ...files2, "/_wg-prerendered/manifest.json": JSON.stringify({ ...MANIFEST, builtAt: Date.now() - 60_000, pages: { "/static-variant/privacy": { ...MANIFEST.pages["/static-variant/privacy"], revalidate: 21_600 } } }) };
    const assets3 = { fetch: async (r: Request | string) => {
      const p = new URL(typeof r === "string" ? r : r.url).pathname;
      const file = p in fresh ? p : `${p}.html` in fresh ? `${p}.html` : null;
      return file ? new Response(fresh[file as keyof typeof fresh]) : new Response("nope", { status: 404 });
    } };
    assert.equal(await (await servePrerendered(new Request(`${WWW}/privacy`), { ASSETS: assets3 }))?.text(), "<html>privacy</html>");
  });
  it("HEAD has no body", async () => {
    const head = await servePrerendered(new Request(`${WWW}/privacy`, { method: "HEAD" }), { ASSETS });
    assert.equal(head?.status, 200);
    assert.equal(head?.body, null);
  });
});

describe("the build step (scripts/prerendered-assets.ts)", () => {
  it("copies the twins' HTML and prefetch files, writes the manifest, the static files and their headers", () => {
    const root = mkdtempSync(join(tmpdir(), "wg-prerendered-"));
    const app = join(root, ".next/server/app");
    mkdirSync(join(app, "static-variant/privacy.segments/static-variant/privacy"), { recursive: true });
    mkdirSync(join(root, ".open-next/assets"), { recursive: true });
    writeFileSync(join(root, ".open-next/assets/_headers"), "/_next/static/*\n  Cache-Control: public, max-age=31536000, immutable\n");
    writeFileSync(join(root, ".next/BUILD_ID"), "B9\n");
    writeFileSync(join(root, ".next/prerender-manifest.json"), JSON.stringify({ routes: {
      "/static-variant/privacy": { initialRevalidateSeconds: false },
      "/static-variant/timed": { initialRevalidateSeconds: 21600 },
      "/static-variant/zero": { initialRevalidateSeconds: 0 },
      "/heritage": { initialRevalidateSeconds: false },
    } }));
    writeFileSync(join(app, "static-variant/privacy.html"), "<html>p</html>");
    writeFileSync(join(app, "static-variant/privacy.meta"), JSON.stringify({ headers: { "x-next-cache-tags": "_N_T_/layout,_N_T_/static-variant/privacy" }, segmentPaths: ["/_tree", "/static-variant/privacy/__PAGE__", "/_missing"] }));
    writeFileSync(join(app, "static-variant/privacy.segments/_tree.segment.rsc"), "tree");
    writeFileSync(join(app, "static-variant/privacy.segments/static-variant/privacy/__PAGE__.segment.rsc"), "page");
    // What the production build writes for /about etc.: timed by the published-pages read, with its tags.
    writeFileSync(join(app, "static-variant/timed.html"), "<html>t</html>");
    writeFileSync(join(app, "static-variant/timed.meta"), JSON.stringify({ headers: { "x-next-cache-tags": "_N_T_/layout,published-pages,db-content" }, segmentPaths: [] }));
    writeFileSync(join(app, "static-variant/zero.html"), "<html>z</html>");
    writeFileSync(join(app, "static-variant/zero.meta"), JSON.stringify({ headers: {} }));
    writeFileSync(join(app, "icon.png.body"), "PNG");
    writeFileSync(join(app, "offline.html"), "<html>offline</html>");
    const { manifest, staticFiles } = writePrerenderedAssets(root, 42);
    assert.deepEqual(manifest, { buildId: "B9", builtAt: 42, pages: {
      "/static-variant/privacy": { tags: ["_N_T_/layout", "_N_T_/static-variant/privacy"], segments: ["/_tree", "/static-variant/privacy/__PAGE__"] },
      "/static-variant/timed": { tags: ["_N_T_/layout", "published-pages", "db-content"], segments: [], revalidate: 21600 },
    } });
    const out = (p: string) => readFileSync(join(root, ".open-next/assets", p), "utf8");
    assert.equal(out("_wg-prerendered/static-variant/privacy.html"), "<html>p</html>");
    assert.equal(out("_wg-prerendered/static-variant/privacy.segments/static-variant/privacy/__PAGE__.segment.rsc"), "page");
    assert.deepEqual(JSON.parse(out("_wg-prerendered/manifest.json")), manifest);
    assert.equal(existsSync(join(root, ".open-next/assets/_wg-prerendered/heritage.html")), false, "only the twins");
    assert.deepEqual(staticFiles, ["/manifest.webmanifest", "/icon.png"]);
    assert.equal(out("manifest.webmanifest"), '{"name":"White Glove Itineraries","short_name":"White Glove","description":"Open your itinerary, travel wallet, and trip group chat.","id":"/","start_url":"/app","display":"standalone","background_color":"#15204A","theme_color":"#15204A","orientation":"portrait","categories":["travel","lifestyle"],"icons":[{"src":"/icon-192.png","sizes":"192x192","type":"image/png","purpose":"any"},{"src":"/icon-512.png","sizes":"512x512","type":"image/png","purpose":"any"},{"src":"/icon-maskable-512.png","sizes":"512x512","type":"image/png","purpose":"maskable"}]}', "byte for byte what /manifest.webmanifest answered before");
    assert.equal(existsSync(join(root, ".open-next/assets/offline.html")), false, "the offline page stays with the Worker");
    const headers = out("_headers");
    assert.match(headers, /^\/_next\/static\/\*/, "the existing rules stay first");
    assert.match(headers, /\n\/manifest\.webmanifest\n {2}X-Content-Type-Options: nosniff\n {2}X-Frame-Options: SAMEORIGIN\n/);
    assert.match(headers, /\n\/icon\.png\n {2}X-Content-Type-Options: nosniff\n/);
    assert.ok(!headers.includes("Content-Security-Policy"));
    writePrerenderedAssets(root, 1_700_000_000_000);
    assert.equal(out("_headers"), headers, "a second run replaces its block");
    for (const line of headers.split("\n")) assert.ok(line.length <= 2000, "Cloudflare refuses _headers lines over 2,000 characters");
    assert.match(headers, /\n\/_wg-prerendered\/\*\n {2}X-Robots-Tag: noindex, nofollow\n/);
  });
});

describe("the Worker uses all of this before Next, and loads Next only when needed", () => {
  it("light routes, then the prerendered copy, then the edge cache and the app; Next is a lazy import", () => {
    const source = readFileSync("cloudflare-worker.ts", "utf8");
    assert.doesNotMatch(source, /^import openNextWorker from/m, "no static import of the OpenNext worker");
    assert.match(source, /import\("\.\/\.open-next\/worker\.js"\)/);
    const light = source.indexOf("serveLightApi(request.clone())");
    const pre = source.indexOf("servePrerendered(request, env)");
    const edge = source.indexOf("edgeCacheDecision(request");
    assert.ok(light > 0 && pre > light && edge > pre, "order: light API, prerendered, edge cache");
  });
  it("the build runs the step after OpenNext", () => {
    assert.match(readFileSync("scripts/cloudflare-build.mjs", "utf8"), /PRERENDERED_ASSETS_STEP = \["tsx", \["scripts\/prerendered-assets\.ts"\]\]/);
  });
});
