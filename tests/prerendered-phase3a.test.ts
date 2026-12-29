import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  choosePrerendered,
  fillWhoTemplate,
  forgetPrerenderedManifest,
  forgetPrerenderedTagMemory,
  servePrerendered,
  type PrerenderedManifest,
} from "@/lib/prerendered-front";
import { forgetEdgeLockCache } from "@/lib/edge-lock";
import { SAMPLE_SLUGS, staticVariantFor, twinCacheControl, whoTemplateFor, WHO_DOOR_PLACEHOLDER, keepNothingInSharedCaches } from "@/lib/static-variants";
import { SAMPLE_ITINERARIES } from "@/data/sample-itineraries";
import { WHO_COPY } from "@/lib/who-copy";

/**
 * Free plan, phase 3a: /offline, the sample itineraries, /join and the
 * "Who are you?" door answered from prebuilt copies without Next. Each null is
 * a request the page itself must answer, exactly as before.
 */
const WWW = "https://www.whitegloveitineraries.com";
const req = (url: string, headers: Record<string, string> = {}, method = "GET") => ({
  method,
  url,
  headers: { get: (n: string) => headers[n.toLowerCase()] ?? null },
});
const DOOR = "TQ79HNjN6ooq";
let savedCodes: string | undefined;
beforeEach(() => { savedCodes = process.env.WGI_TRAVELER_CODES; process.env.WGI_TRAVELER_CODES = "1"; });
afterEach(() => { if (savedCodes === undefined) delete process.env.WGI_TRAVELER_CODES; else process.env.WGI_TRAVELER_CODES = savedCodes; });

describe("which requests get a prebuilt copy (lib/static-variants.ts)", () => {
  it("/offline, the samples index and every sample, with or without one ?lang", () => {
    assert.equal(staticVariantFor(req(`${WWW}/offline`)), "/static-variant/offline");
    assert.equal(staticVariantFor(req(`${WWW}/sample-itineraries`)), "/static-variant/sample-itineraries");
    assert.equal(staticVariantFor(req(`${WWW}/sample-itineraries/?lang=es`)), "/static-variant/sample-itineraries");
    for (const { slug } of SAMPLE_ITINERARIES) {
      assert.equal(staticVariantFor(req(`${WWW}/sample-itineraries/${slug}`)), `/static-variant/sample-itineraries/${slug}`);
      assert.equal(staticVariantFor(req(`${WWW}/sample-itineraries/${slug}?lang=he`)), `/static-variant/sample-itineraries/${slug}`);
    }
  });
  it("the sample list here is the data file's, in step", () => {
    assert.deepEqual([...SAMPLE_SLUGS].sort(), SAMPLE_ITINERARIES.map((s) => s.slug).sort());
  });
  it("not: an unknown sample, a query, a cookie of ours, a POST", () => {
    assert.equal(staticVariantFor(req(`${WWW}/sample-itineraries/nowhere`)), null);
    assert.equal(staticVariantFor(req(`${WWW}/sample-itineraries/four-days-in-paris?utm_source=x`)), null);
    assert.equal(staticVariantFor(req(`${WWW}/offline`, { cookie: "white_glove_account=x" })), null);
    assert.equal(staticVariantFor(req(`${WWW}/join`, {}, "POST")), null);
  });
  it("/sample-itinerary now has a timed copy, retired via D1 tags on planner/border/page edits", () => {
    assert.equal(staticVariantFor(req(`${WWW}/sample-itinerary`)), "/static-variant/sample-itinerary");
    assert.equal(staticVariantFor(req(`${WWW}/sample-itinerary?lang=he`)), null); // Hebrew is rendered by the page, not the English twin
    assert.equal(existsSync("app/static-variant/sample-itinerary/page.tsx"), true);
  });
  it("/join: one copy for personal codes on, one for off; anything in the query is the page's", () => {
    assert.equal(staticVariantFor(req(`${WWW}/join`)), "/static-variant/join-codes");
    assert.equal(staticVariantFor(req(`${WWW}/join?lang=he`)), "/static-variant/join-codes");
    delete process.env.WGI_TRAVELER_CODES;
    assert.equal(staticVariantFor(req(`${WWW}/join`)), "/static-variant/join");
    assert.equal(staticVariantFor(req(`${WWW}/join?invite=abc`)), null);
  });
  it("caching headers stay what Next sent (captured from production, d2f67ef9)", () => {
    for (const p of ["/offline", "/sample-itineraries", "/sample-itineraries?lang=es"]) {
      assert.equal(twinCacheControl(req(WWW + p)), "s-maxage=31536000, stale-while-revalidate=2592000");
    }
    for (const p of ["/join", "/join?lang=he", "/sample-itineraries/four-days-in-paris", "/sample-itineraries/four-days-in-paris?lang=he"]) {
      assert.equal(twinCacheControl(req(WWW + p)), "private, no-cache, no-store, max-age=0, must-revalidate");
    }
    const next = keepNothingInSharedCaches(req(`${WWW}/join`), new Response("x", { headers: { "cache-control": "s-maxage=31536000" } }));
    assert.equal(next.headers.get("cache-control"), "private, no-cache, no-store, max-age=0, must-revalidate");
  });
});

describe("the Who are you? door (whoTemplateFor)", () => {
  it("both doors, in the language the link asks for", () => {
    assert.deepEqual(whoTemplateFor(req(`${WWW}/t/${DOOR}/who`)), { route: "/static-variant/who/en", door: DOOR });
    assert.deepEqual(whoTemplateFor(req(`${WWW}/i/${DOOR}/who/?lang=he`)), { route: "/static-variant/who/he", door: DOOR });
    assert.deepEqual(whoTemplateFor(req(`${WWW}/t/${DOOR}/who?lang=es`)), { route: "/static-variant/who/es", door: DOOR });
    assert.deepEqual(whoTemplateFor(req(`${WWW}/t/${DOOR}/who?lang=en`)), { route: "/static-variant/who/en", door: DOOR });
  });
  it("a cookie of ours still gets the copy (the door page reads no cookie)", () => {
    assert.deepEqual(whoTemplateFor(req(`${WWW}/t/${DOOR}/who`, { cookie: "a=1; white_glove_traveler=x" })), { route: "/static-variant/who/en", door: DOOR });
    assert.deepEqual(whoTemplateFor(req(`${WWW}/t/${DOOR}/who?lang=he`, { cookie: "white_glove_account=x" })), { route: "/static-variant/who/he", door: DOOR });
  });
  it("not: codes off (the page is a 404), another query, two langs, a strange door, a POST", () => {
    assert.equal(whoTemplateFor(req(`${WWW}/t/${DOOR}/who?lang=fr`)), null);
    assert.equal(whoTemplateFor(req(`${WWW}/t/${DOOR}/who?lang=he&lang=es`)), null);
    assert.equal(whoTemplateFor(req(`${WWW}/t/${DOOR}/who?_rsc=1`)), null);
    assert.equal(whoTemplateFor(req(`${WWW}/t/ab%3Cx%3Ecd/who`)), null);
    assert.equal(whoTemplateFor(req(`${WWW}/t/abc/who`)), null, "shorter than a door");
    assert.equal(whoTemplateFor(req(`${WWW}/t/${WHO_DOOR_PLACEHOLDER}/who`)), null);
    assert.equal(whoTemplateFor(req(`${WWW}/t/${DOOR}/who`, {}, "POST")), null);
    assert.equal(whoTemplateFor(req(`${WWW}/t/${DOOR}/app`)), null);
    delete process.env.WGI_TRAVELER_CODES;
    assert.equal(whoTemplateFor(req(`${WWW}/t/${DOOR}/who`)), null);
  });
  it("the door goes in only where the placeholder was, and only a well-formed one", () => {
    const html = `<a href="/login?next=%2Fi%2F${WHO_DOOR_PLACEHOLDER}%2Fapp">x</a><script>{"shareId":"${WHO_DOOR_PLACEHOLDER}"}<\/script>`;
    assert.equal(fillWhoTemplate(html, DOOR), `<a href="/login?next=%2Fi%2F${DOOR}%2Fapp">x</a><script>{"shareId":"${DOOR}"}<\/script>`);
    assert.equal(fillWhoTemplate("<html>no placeholder</html>", DOOR), null);
    assert.equal(fillWhoTemplate(html, "a\"><script>"), null);
  });
});

const MANIFEST: PrerenderedManifest = {
  buildId: "B3",
  builtAt: 1_000,
  pages: {
    "/static-variant/who/en": { tags: ["_N_T_/layout"], segments: ["/_tree"] },
    "/static-variant/who/he": { tags: ["_N_T_/layout"], segments: ["/_tree"] },
    "/static-variant/sample-itineraries/four-days-in-paris": { tags: ["_N_T_/layout", "_N_T_/static-variant/sample-itineraries/four-days-in-paris"], segments: [] },
    "/static-variant/offline": { tags: ["_N_T_/layout", "_N_T_/static-variant/offline"], segments: [] },
  },
};

describe("choosePrerendered: the door's page, never its router data", () => {
  it("the page, with the door to fill", () => {
    assert.deepEqual(choosePrerendered(req(`${WWW}/t/${DOOR}/who?lang=he`), MANIFEST), { kind: "html", route: "/static-variant/who/he", asset: "/_wg-prerendered/static-variant/who/he.html", fill: DOOR });
  });
  it("not its RSC requests, not a missing copy, not the other brand, not from the archive", () => {
    assert.equal(choosePrerendered(req(`${WWW}/t/${DOOR}/who`, { rsc: "1" }), MANIFEST), null);
    assert.equal(choosePrerendered(req(`${WWW}/t/${DOOR}/who?lang=es`), MANIFEST), null);
    assert.equal(choosePrerendered(req("https://www.whiteglovekoshertravel.com/t/" + DOOR + "/who"), MANIFEST), null);
    assert.equal(choosePrerendered(req(`${WWW}/t/${DOOR}/who`, { referer: `${WWW}/site/x` }), MANIFEST), null);
  });
});

describe("serving the copies, end to end with fake assets", () => {
  const template = `<html><body>who <a href="/login?next=%2Fi%2F${WHO_DOOR_PLACEHOLDER}%2Fapp">${WHO_COPY.he.signInEmail}</a> {"shareId":"${WHO_DOOR_PLACEHOLDER}"}</body></html>`;
  const files: Record<string, string> = {
    "/_wg-prerendered/manifest.json": JSON.stringify(MANIFEST),
    "/_wg-prerendered/static-variant/who/en.html": template,
    "/_wg-prerendered/static-variant/who/he.html": "<html>a copy built without the placeholder</html>",
    "/_wg-prerendered/static-variant/sample-itineraries/four-days-in-paris.html": "<html>paris</html>",
    "/_wg-prerendered/static-variant/offline.html": "<html>offline</html>",
  };
  const ASSETS = { fetch: async (r: Request | string) => {
    const p = new URL(typeof r === "string" ? r : r.url).pathname;
    const file = p in files ? p : `${p}.html` in files ? `${p}.html` : null;
    return file ? new Response(files[file], { headers: { etag: '"e1"' } }) : new Response("nope", { status: 404 });
  } };
  // OpenNext's D1 revalidations table: tag key "<buildId>/<tag>", revalidatedAt in ms.
  const d1 = (rows: [string, number][], fail = false) => ({
    prepare: () => ({ bind: () => ({ raw: async () => { if (fail) throw new Error("D1 down"); return rows.map(([tag, at]) => [tag, at, null]); } }) }),
  });
  let lock: string | undefined;
  beforeEach(() => { forgetPrerenderedManifest(); forgetPrerenderedTagMemory(); forgetEdgeLockCache(); lock = process.env.SITE_LOCK_ENABLED; delete process.env.SITE_LOCK_ENABLED; });
  afterEach(() => { if (lock === undefined) delete process.env.SITE_LOCK_ENABLED; else process.env.SITE_LOCK_ENABLED = lock; });

  it("the door's page with the real door written in, kept nowhere, no ETag", async () => {
    const page = await servePrerendered(new Request(`${WWW}/t/${DOOR}/who`, { headers: { "if-none-match": '"e1"' } }), { ASSETS });
    assert.equal(page?.status, 200);
    const body = await page!.text();
    assert.ok(body.includes(`%2Fi%2F${DOOR}%2Fapp`) && body.includes(`"shareId":"${DOOR}"`));
    assert.ok(!body.includes(WHO_DOOR_PLACEHOLDER));
    assert.equal(page!.headers.get("cache-control"), "private, no-cache, no-store, max-age=0, must-revalidate");
    assert.equal(page!.headers.get("etag"), null);
    assert.equal(page!.headers.get("x-nextjs-prerender"), null);
    assert.equal(page!.headers.get("x-wg-prerendered"), "template");
    assert.equal(page!.headers.get("content-type"), "text/html; charset=utf-8");
  });
  it("the app answers: a copy without the placeholder, a HEAD, a locked site", async () => {
    assert.equal(await servePrerendered(new Request(`${WWW}/t/${DOOR}/who?lang=he`), { ASSETS }), null);
    assert.equal(await servePrerendered(new Request(`${WWW}/t/${DOOR}/who`, { method: "HEAD" }), { ASSETS }), null);
    process.env.SITE_LOCK_ENABLED = "true";
    assert.equal(await servePrerendered(new Request(`${WWW}/t/${DOOR}/who`), { ASSETS }), null);
  });

  // NEVER STALE. A copy is served only while none of its cache tags was marked
  // in D1 after the build (the same table and rule OpenNext's tag cache uses,
  // so an admin save that marks a tag also retires the copy), and a failed
  // read means "changed".
  it("a sample copy is served while its tags are unmarked, and never after a mark", async () => {
    const path = `${WWW}/sample-itineraries/four-days-in-paris`;
    const tag = "B3/_N_T_/static-variant/sample-itineraries/four-days-in-paris";
    assert.equal(await (await servePrerendered(new Request(path), { ASSETS, NEXT_TAG_CACHE_D1: d1([[tag, 500]]) }))?.text(), "<html>paris</html>", "marked before the build: still current");
    forgetPrerenderedTagMemory();
    assert.equal(await servePrerendered(new Request(path), { ASSETS, NEXT_TAG_CACHE_D1: d1([[tag, 2_000]]) }), null, "marked after the build: the app answers");
    forgetPrerenderedTagMemory();
    assert.equal(await servePrerendered(new Request(path), { ASSETS, NEXT_TAG_CACHE_D1: d1([["B3/_N_T_/layout", 2_000]]) }), null, "the layout marked: the app answers");
    forgetPrerenderedTagMemory();
    assert.equal(await servePrerendered(new Request(path), { ASSETS, NEXT_TAG_CACHE_D1: d1([], true) }), null, "D1 unreadable: the app answers");
    forgetPrerenderedTagMemory();
    assert.equal(await servePrerendered(new Request(path), { ASSETS, NEXT_TAG_CACHE_D1: d1([["B2/_N_T_/static-variant/sample-itineraries/four-days-in-paris", 9_000]]) })?.then((r) => r?.status), 200, "another build's mark is not this copy's");
  });
  it("/offline keeps its shared caching", async () => {
    const page = await servePrerendered(new Request(`${WWW}/offline`), { ASSETS });
    assert.equal(page?.headers.get("cache-control"), "s-maxage=31536000, stale-while-revalidate=2592000");
    assert.equal(await page?.text(), "<html>offline</html>");
  });
});

describe("the copies show what the pages show", () => {
  const read = (p: string) => readFileSync(p, "utf8");
  it("each page and its copy render the same view", () => {
    for (const [page, copy, view] of [
      ["app/offline/page.tsx", "app/static-variant/offline/page.tsx", "OfflineView"],
      ["app/sample-itineraries/page.tsx", "app/static-variant/sample-itineraries/page.tsx", "SampleItinerariesView"],
      ["app/sample-itineraries/[slug]/page.tsx", "app/static-variant/sample-itineraries/[slug]/page.tsx", "SampleItineraryDetailView"],
      ["app/join/page.tsx", "app/static-variant/join/page.tsx", "JoinView"],
      ["app/join/page.tsx", "app/static-variant/join-codes/page.tsx", "JoinView"],
      ["app/t/[shareId]/who/page.tsx", "app/static-variant/who/[lang]/page.tsx", "WhoView"],
      ["app/i/[shareId]/who/page.tsx", "app/static-variant/who/[lang]/page.tsx", "WhoView"],
    ]) {
      assert.match(read(page), new RegExp(`<${view} `), page);
      assert.match(read(copy), new RegExp(`<${view} `), copy);
    }
  });
  it("the shared views read nothing an admin edits or a request carries", () => {
    for (const view of ["OfflineView", "SampleItinerariesView", "SampleItineraryDetailView", "JoinView", "WhoView"]) {
      const src = read(`components/page-views/${view}.tsx`);
      assert.doesNotMatch(src, /next\/headers|@\/lib\/pages|@\/lib\/prisma|-store"|@\/lib\/site-brand"|cachedRead|unstable_cache|searchParams/, view);
    }
  });
  it("the door's server checks are untouched: the pages still 404 with codes off, and the copy checks nothing", () => {
    for (const p of ["app/t/[shareId]/who/page.tsx", "app/i/[shareId]/who/page.tsx"]) assert.match(read(p), /if \(!travelerCodesEnabled\(\)\) notFound\(\);/);
    assert.match(read("components/identity/WhoAreYou.tsx"), /\/api\/trip-identity\/who\?share=/);
  });
});
