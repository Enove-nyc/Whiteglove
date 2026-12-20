import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  forgetPrerenderedManifest,
  forgetPrerenderedTagMemory,
  servePrerendered,
  type PrerenderedManifest,
} from "@/lib/prerendered-front";
import { forgetEdgeLockCache } from "@/lib/edge-lock";
import { staticVariantFor, twinCacheControl } from "@/lib/static-variants";
import { PLANNER_ASSUMPTIONS_TAG } from "@/lib/planner-settings-store";
import { BORDER_CROSSINGS_TAG } from "@/lib/border-store";
import { DB_CONTENT_TAG } from "@/lib/cache-tags";

/**
 * /sample-itinerary served as a timed prerendered copy through servePrerendered,
 * retired immediately via D1 revalidations when an admin saves planner
 * assumptions, border crossings or published pages, or when D1 is unreadable or
 * the refresh window expires.
 */
const WWW = "https://www.whitegloveitineraries.com";
const req = (url: string, headers: Record<string, string> = {}, method = "GET") => ({
  method,
  url,
  headers: { get: (n: string) => headers[n.toLowerCase()] ?? null },
});

describe("/sample-itinerary prerendered copy and admin tag busting", () => {
  it("routes signed-out GET/HEAD (plain or one ?lang) to the twin, never with cookies or other queries", () => {
    assert.equal(staticVariantFor(req(`${WWW}/sample-itinerary`)), "/static-variant/sample-itinerary");
    assert.equal(staticVariantFor(req(`${WWW}/sample-itinerary?lang=he`)), "/static-variant/sample-itinerary");
    assert.equal(staticVariantFor(req(`${WWW}/sample-itinerary?lang=es`)), "/static-variant/sample-itinerary");
    assert.equal(staticVariantFor(req(`${WWW}/sample-itinerary?utm_source=x`)), null);
    assert.equal(staticVariantFor(req(`${WWW}/sample-itinerary`, { cookie: "white_glove_account=x" })), null);
    assert.equal(staticVariantFor(req(`${WWW}/sample-itinerary`, {}, "POST")), null);
    assert.equal(twinCacheControl(req(`${WWW}/sample-itinerary`)), "private, no-cache, no-store, max-age=0, must-revalidate");
  });

  it("page and twin render the same shared view", () => {
    assert.match(readFileSync("app/sample-itinerary/page.tsx", "utf8"), /<SampleItineraryView /);
    assert.match(readFileSync("app/static-variant/sample-itinerary/page.tsx", "utf8"), /<SampleItineraryView /);
  });

  it("planner and border stores cache with tags and bust them on every admin write", () => {
    const planner = readFileSync("lib/planner-settings-store.ts", "utf8");
    assert.match(planner, /cachedRead\([^)]*PLANNER_ASSUMPTIONS_TAG/);
    assert.match(planner, /saveAssumptions[\s\S]*?await bustTag\(PLANNER_ASSUMPTIONS_TAG\)/);
    assert.match(planner, /resetAssumptions[\s\S]*?await bustTag\(PLANNER_ASSUMPTIONS_TAG\)/);

    const borders = readFileSync("lib/border-store.ts", "utf8");
    assert.match(borders, /cachedRead\([^)]*BORDER_CROSSINGS_TAG/);
    assert.match(borders, /saveCrossing[\s\S]*?await bustTag\(BORDER_CROSSINGS_TAG\)/);
    assert.match(borders, /clearCrossing[\s\S]*?await bustTag\(BORDER_CROSSINGS_TAG\)/);
  });

  describe("never stale: D1 revalidations retire the copy immediately", () => {
    const BUILT = Date.now() - 60_000;
    const MANIFEST: PrerenderedManifest = {
      buildId: "B3B",
      builtAt: BUILT,
      pages: {
        "/static-variant/sample-itinerary": {
          tags: ["_N_T_/layout", PLANNER_ASSUMPTIONS_TAG, BORDER_CROSSINGS_TAG, "published-pages", DB_CONTENT_TAG],
          segments: [],
          revalidate: 21_600,
        },
      },
    };
    const files: Record<string, string> = {
      "/_wg-prerendered/manifest.json": JSON.stringify(MANIFEST),
      "/_wg-prerendered/static-variant/sample-itinerary.html": "<html>lake como</html>",
    };
    const ASSETS = {
      fetch: async (r: Request | string) => {
        const p = new URL(typeof r === "string" ? r : r.url).pathname;
        const file = p in files ? p : `${p}.html` in files ? `${p}.html` : null;
        return file ? new Response(files[file], { headers: { etag: '"lc1"' } }) : new Response("nope", { status: 404 });
      },
    };
    const d1 = (rows: [string, number][], fail = false) => ({
      prepare: () => ({ bind: () => ({ raw: async () => { if (fail) throw new Error("D1 down"); return rows.map(([tag, at]) => [tag, at, null]); } }) }),
    });

    let lock: string | undefined;
    beforeEach(() => {
      forgetPrerenderedManifest();
      forgetPrerenderedTagMemory();
      forgetEdgeLockCache();
      lock = process.env.SITE_LOCK_ENABLED;
      delete process.env.SITE_LOCK_ENABLED;
    });
    afterEach(() => {
      if (lock === undefined) delete process.env.SITE_LOCK_ENABLED;
      else process.env.SITE_LOCK_ENABLED = lock;
    });

    it("serves the copy while unmarked, and falls back to Next as soon as any planner, border, page or db tag is marked after build", async () => {
      const url = `${WWW}/sample-itinerary`;
      const fresh = await servePrerendered(new Request(url), { ASSETS, NEXT_TAG_CACHE_D1: d1([[`B3B/${PLANNER_ASSUMPTIONS_TAG}`, BUILT - 1_000]]) });
      assert.equal(fresh?.status, 200);
      assert.equal(await fresh?.text(), "<html>lake como</html>");
      assert.equal(fresh?.headers.get("cache-control"), "private, no-cache, no-store, max-age=0, must-revalidate");
      assert.equal(fresh?.headers.get("x-wg-prerendered"), "asset");

      for (const tag of [PLANNER_ASSUMPTIONS_TAG, BORDER_CROSSINGS_TAG, "published-pages", DB_CONTENT_TAG]) {
        forgetPrerenderedTagMemory();
        const res = await servePrerendered(new Request(url), { ASSETS, NEXT_TAG_CACHE_D1: d1([[`B3B/${tag}`, BUILT + 5_000]]) });
        assert.equal(res, null, `tag ${tag} marked after build must fall back to Next`);
      }

      forgetPrerenderedTagMemory();
      assert.equal(await servePrerendered(new Request(url), { ASSETS, NEXT_TAG_CACHE_D1: d1([], true) }), null, "D1 error must fall back to Next");
    });

    it("falls back to Next once past the refresh window", async () => {
      const expiredFiles = {
        ...files,
        "/_wg-prerendered/manifest.json": JSON.stringify({ ...MANIFEST, builtAt: Date.now() - 7 * 3600_000 }),
      };
      const expiredAssets = {
        fetch: async (r: Request | string) => {
          const p = new URL(typeof r === "string" ? r : r.url).pathname;
          const file = p in expiredFiles ? p : `${p}.html` in expiredFiles ? `${p}.html` : null;
          return file ? new Response(expiredFiles[file as keyof typeof expiredFiles]) : new Response("nope", { status: 404 });
        },
      };
      assert.equal(await servePrerendered(new Request(`${WWW}/sample-itinerary`), { ASSETS: expiredAssets }), null);
    });
  });
});
