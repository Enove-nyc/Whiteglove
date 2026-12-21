import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { staticVariantFor, twinCacheControl } from "@/lib/static-variants";
import {
  buildSignedOutCacheUrl,
  CACHE_STATUS_HEADER,
  clearInflightSignedOutCache,
  FRESH_TTL_S,
  handleSignedOutPageCache,
  readShareState,
  signedOutCacheTarget,
  type EdgeCache,
  type ShareState,
} from "@/lib/signed-out-page-cache";
import { withDocumentLang } from "@/lib/document-lang";
import { accountKey, dataKey, shareKey } from "@/lib/account-core";

const WWW = "https://www.whitegloveitineraries.com";

function req(url: string, headers: Record<string, string> = {}) {
  return new Request(url, { headers });
}

function makeMemoryCache(): EdgeCache & { map: Map<string, Response> } {
  const map = new Map<string, Response>();
  return {
    map,
    async match(key: Request | string) {
      const k = typeof key === "string" ? key : key.url;
      const found = map.get(k);
      return found ? found.clone() : undefined;
    },
    async put(key: Request | string, response: Response) {
      const k = typeof key === "string" ? key : key.url;
      map.set(k, response.clone());
    },
  };
}

function makeCtx() {
  const pending: Promise<unknown>[] = [];
  return {
    waitUntil(p: Promise<unknown>) {
      pending.push(p);
    },
    async flush() {
      await Promise.all(pending);
      pending.length = 0;
    },
  };
}

function htmlResponse(body: string, extraHeaders: Record<string, string> = {}, status = 200) {
  return new Response(body, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", ...extraHeaders },
  });
}

describe("signed-out caching rules", () => {
  beforeEach(() => {
    clearInflightSignedOutCache();
  });

  it("serves /privacy?app=1 in en, es, he from prerendered copies only when signed out", () => {
    assert.equal(staticVariantFor(req(WWW + "/privacy?app=1")), "/static-variant/privacy/app");
    assert.equal(staticVariantFor(req(WWW + "/privacy?app=1&lang=en")), "/static-variant/privacy/app");
    assert.equal(staticVariantFor(req(WWW + "/privacy?app=1&lang=he")), "/static-variant/privacy/app/he");
    assert.equal(staticVariantFor(req(WWW + "/privacy?app=1&lang=es")), "/static-variant/privacy/app/es");
    assert.equal(staticVariantFor(req(WWW + "/privacy?app=1", { cookie: "white_glove_account=abc" })), null);
    assert.equal(staticVariantFor(req(WWW + "/privacy?app=1&lang=he", { cookie: "white_glove_account=abc" })), null);
    assert.equal(staticVariantFor(req(WWW + "/privacy?app=1", { authorization: "Bearer abc" })), null);
    assert.equal(staticVariantFor(req(WWW + "/privacy?app=0")), null);
    assert.match(twinCacheControl(req(WWW + "/privacy?app=1")), /no-store/);
    // Hebrew RTL document lang helper sets lang="he" dir="rtl"
    const rtl = withDocumentLang('<html lang="en"><body><main lang="he" dir="rtl">שלום</main></body></html>');
    assert.match(rtl, /<html lang="he" dir="rtl">/);
    assert.ok(readFileSync("scripts/prerendered-assets.ts", "utf8").includes("privacy\\/app"));
  });

  it("never caches print, share or /itinerary when a session cookie or Authorization is present", () => {
    assert.equal(signedOutCacheTarget(req(WWW + "/itinerary"))?.kind, "itinerary");
    assert.equal(signedOutCacheTarget(req(WWW + "/i/abcdefghij/print"))?.kind, "print");
    assert.equal(signedOutCacheTarget(req(WWW + "/i/abcdefghij"))?.kind, "share");
    for (const path of ["/itinerary", "/i/abcdefghij/print", "/i/abcdefghij", "/i/abcdefghij?lang=he"]) {
      assert.equal(signedOutCacheTarget(req(WWW + path, { cookie: "white_glove_account=abc" })), null, path + " cookie");
      assert.equal(signedOutCacheTarget(req(WWW + path, { authorization: "Bearer abc" })), null, path + " authorization");
    }
    assert.equal(signedOutCacheTarget(req(WWW + "/i/abcdefghij/print?foo=bar")), null);
    assert.equal(signedOutCacheTarget(new Request(WWW + "/itinerary", { method: "POST" })), null);
  });

  it("never stores responses that carry Set-Cookie", async () => {
    const cache = makeMemoryCache();
    const ctx = makeCtx();
    let renders = 0;
    const render = async () => {
      renders += 1;
      return htmlResponse("<html>guest</html>", { "set-cookie": "white_glove_account=secret; HttpOnly" });
    };
    const r1 = await handleSignedOutPageCache(req(WWW + "/itinerary"), ctx, render, { cache, acquireLock: async () => true, releaseLock: async () => {} });
    await ctx.flush();
    assert.equal(r1?.headers.get(CACHE_STATUS_HEADER), "bypass");
    assert.equal(cache.map.size, 0);
    assert.equal(renders, 1);
  });

  it("invalidates immediately on trip edit, share revocation, trip deletion, and account deletion", async () => {
    const cache = makeMemoryCache();
    const ctx = makeCtx();
    let state: ShareState | null = { version: "2026-12-21T01:00:00Z|2026-12-21T01:00:00Z|", ownerEmail: "a@example.com" };
    let renders = 0;
    const render = async () => {
      renders += 1;
      return htmlResponse("<html>v" + renders + "</html>");
    };
    const deps = {
      cache,
      readShareState: async () => state,
      acquireLock: async () => true,
      releaseLock: async () => {},
      recordOpen: async () => {},
    };

    // Initial miss -> stored
    const r1 = await handleSignedOutPageCache(req(WWW + "/i/abcdefghij/print"), ctx, render, deps);
    await ctx.flush();
    assert.equal(r1?.headers.get(CACHE_STATUS_HEADER), "miss");
    assert.equal(await r1?.text(), "<html>v1</html>");

    // Second request -> hit
    const r2 = await handleSignedOutPageCache(req(WWW + "/i/abcdefghij/print"), ctx, render, deps);
    assert.equal(r2?.headers.get(CACHE_STATUS_HEADER), "hit");
    assert.equal(await r2?.text(), "<html>v1</html>");
    assert.equal(renders, 1);

    // Trip edited (updatedAt changes) -> immediate miss and fresh HTML
    state = { version: "2026-12-21T02:00:00Z|2026-12-21T02:00:00Z|", ownerEmail: "a@example.com" };
    const r3 = await handleSignedOutPageCache(req(WWW + "/i/abcdefghij/print"), ctx, render, deps);
    await ctx.flush();
    assert.equal(r3?.headers.get(CACHE_STATUS_HEADER), "miss");
    assert.equal(await r3?.text(), "<html>v2</html>");
    assert.equal(renders, 2);

    // Share turned off / trip deleted / account deleted -> readShareState returns null -> immediate bypass
    state = null;
    const r4 = await handleSignedOutPageCache(req(WWW + "/i/abcdefghij/print"), ctx, render, deps);
    assert.equal(r4, null, "revoked/deleted share must bypass cache immediately");
  });

  it("readShareState rejects missing share, private self share, deleted account, deleted trip, and revoked share", async () => {
    const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
    const prevTok = process.env.UPSTASH_REDIS_REST_TOKEN;
    const origFetch = globalThis.fetch;
    process.env.UPSTASH_REDIS_REST_URL = "https://mock.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "mock-token";

    const store = new Map<string, string>();
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/pipeline")) {
        const cmds = JSON.parse(String(init?.body ?? "[]")) as string[][];
        const results = cmds.map((c) => ({ result: c[0] === "GET" ? (store.get(c[1]) ?? null) : null }));
        return new Response(JSON.stringify(results), { status: 200 });
      }
      const m = /\/get\/(.+)$/.exec(url);
      if (m) {
        const key = decodeURIComponent(m[1]);
        return new Response(JSON.stringify({ result: store.get(key) ?? null }), { status: 200 });
      }
      return new Response(JSON.stringify({ result: null }), { status: 200 });
    }) as typeof fetch;

    try {
      const owner = "owner@example.com";
      const shareId = "share123456";
      // 1. Valid active share
      store.set(shareKey(shareId), JSON.stringify({ ownerEmail: owner, kind: "client" }));
      store.set(accountKey(owner), JSON.stringify({ email: owner }));
      store.set(dataKey(owner), JSON.stringify({
        route: [],
        favorites: [],
        updatedAt: "2026-12-21T01:00:00Z",
        trips: [{ id: "t1", name: "Trip", shareId, itinerary: { title: "Trip", flights: [], lodging: [], activities: [] }, route: [], createdAt: "2026-12-21T00:00:00Z", updatedAt: "2026-12-21T01:00:00Z" }],
      }));
      const ok = await readShareState(shareId, "share");
      assert.ok(ok && ok.version.includes("2026-12-21T01:00:00Z"));

      // 2. Private self share -> null
      store.set(shareKey(shareId), JSON.stringify({ ownerEmail: owner, kind: "self" }));
      assert.equal(await readShareState(shareId, "share"), null);

      // 3. Turned off (share key deleted) -> null
      store.delete(shareKey(shareId));
      assert.equal(await readShareState(shareId, "share"), null);

      // 4. Trip deleted (share key somehow left behind, trip removed from trips) -> null
      store.set(shareKey(shareId), JSON.stringify({ ownerEmail: owner, kind: "client" }));
      store.set(dataKey(owner), JSON.stringify({
        route: [],
        favorites: [],
        updatedAt: "2026-12-21T02:00:00Z",
        trips: [{ id: "t2", name: "Other", shareId: "other12345", itinerary: { title: "Other", flights: [], lodging: [], activities: [] }, route: [], createdAt: "2026-12-21T00:00:00Z", updatedAt: "2026-12-21T02:00:00Z" }],
      }));
      assert.equal(await readShareState(shareId, "share"), null);

      // 5. Account deleted (accountKey and dataKey deleted, share key left behind) -> null
      store.delete(accountKey(owner));
      store.delete(dataKey(owner));
      assert.equal(await readShareState(shareId, "share"), null);
    } finally {
      globalThis.fetch = origFetch;
      if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL; else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
      if (prevTok === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN; else process.env.UPSTASH_REDIS_REST_TOKEN = prevTok;
    }
  });

  it("separates cache keys by language and locale (?lang, lang cookie, Accept-Language) so he and en never cross", async () => {
    const cache = makeMemoryCache();
    const ctx = makeCtx();
    const state: ShareState = { version: "v1", ownerEmail: "a@example.com" };
    const deps = {
      cache,
      readShareState: async () => state,
      acquireLock: async () => true,
      releaseLock: async () => {},
      recordOpen: async () => {},
    };

    const enReq = req(WWW + "/i/abcdefghij?lang=en");
    const heReq = req(WWW + "/i/abcdefghij?lang=he");
    const cookieHeReq = req(WWW + "/i/abcdefghij", { cookie: "wg_lang=he" });
    const acceptHeReq = req(WWW + "/i/abcdefghij", { "accept-language": "he-IL,he;q=0.9" });

    const kEn = buildSignedOutCacheUrl(signedOutCacheTarget(enReq)!, "v1", "2026-12-21");
    const kHe = buildSignedOutCacheUrl(signedOutCacheTarget(heReq)!, "v1", "2026-12-21");
    const kCookieHe = buildSignedOutCacheUrl(signedOutCacheTarget(cookieHeReq)!, "v1", "2026-12-21");
    const kAcceptHe = buildSignedOutCacheUrl(signedOutCacheTarget(acceptHeReq)!, "v1", "2026-12-21");
    assert.equal(new Set([kEn, kHe, kCookieHe, kAcceptHe]).size, 4);

    // Populate en, then fetch he -> must miss and render Hebrew, not return English
    const rEn = await handleSignedOutPageCache(enReq, ctx, async () => htmlResponse('<html lang="en">English</html>'), deps);
    await ctx.flush();
    assert.equal(rEn?.headers.get(CACHE_STATUS_HEADER), "miss");

    const rHe = await handleSignedOutPageCache(heReq, ctx, async () => htmlResponse('<html lang="he" dir="rtl">עברית</html>'), deps);
    await ctx.flush();
    assert.equal(rHe?.headers.get(CACHE_STATUS_HEADER), "miss");
    assert.match(await rHe!.text(), /dir="rtl".*עברית/);

    // Subsequent en still returns English, he still returns Hebrew
    const rEn2 = await handleSignedOutPageCache(enReq, ctx, async () => htmlResponse("wrong"), deps);
    const rHe2 = await handleSignedOutPageCache(heReq, ctx, async () => htmlResponse("wrong"), deps);
    assert.equal(rEn2?.headers.get(CACHE_STATUS_HEADER), "hit");
    assert.equal(rHe2?.headers.get(CACHE_STATUS_HEADER), "hit");
    assert.match(await rEn2!.text(), /English/);
    assert.match(await rHe2!.text(), /dir="rtl".*עברית/);
  });

  it("prevents stampedes via in-isolate coalescing, cross-isolate Redis lock wait, and stale-while-revalidate", async () => {
    const cache = makeMemoryCache();
    const ctx = makeCtx();
    let now = 1_700_000_000_000;
    let renders = 0;

    // 1. In-isolate concurrent requests coalesce into a single render
    let releaseRender!: () => void;
    const gate = new Promise<void>((r) => { releaseRender = r; });
    const slowRender = async () => {
      renders += 1;
      await gate;
      return htmlResponse("<html>fresh-" + renders + "</html>");
    };
    const p1 = handleSignedOutPageCache(req(WWW + "/itinerary"), ctx, slowRender, {
      cache, now: () => now, acquireLock: async () => true, releaseLock: async () => {},
    });
    const p2 = handleSignedOutPageCache(req(WWW + "/itinerary"), ctx, slowRender, {
      cache, now: () => now, acquireLock: async () => true, releaseLock: async () => {},
    });
    releaseRender();
    const [a, b] = await Promise.all([p1, p2]);
    await ctx.flush();
    assert.equal(renders, 1);
    assert.equal(a?.headers.get(CACHE_STATUS_HEADER), "miss");
    assert.equal(b?.headers.get(CACHE_STATUS_HEADER), "coalesced");

    // 2. Stale-while-revalidate past FRESH_TTL_S serves stale immediately and refreshes in background
    now += (FRESH_TTL_S + 60) * 1000;
    const staleRes = await handleSignedOutPageCache(
      req(WWW + "/itinerary"),
      ctx,
      async () => {
        renders += 1;
        return htmlResponse("<html>refreshed-" + renders + "</html>");
      },
      { cache, now: () => now, acquireLock: async () => true, releaseLock: async () => {} },
    );
    assert.equal(staleRes?.headers.get(CACHE_STATUS_HEADER), "stale");
    assert.equal(await staleRes?.text(), "<html>fresh-1</html>");
    await ctx.flush();
    assert.equal(renders, 2);

    // Next request sees the refreshed copy as a fresh hit
    const afterRefresh = await handleSignedOutPageCache(req(WWW + "/itinerary"), ctx, async () => htmlResponse("unused"), {
      cache, now: () => now, acquireLock: async () => true, releaseLock: async () => {},
    });
    assert.equal(afterRefresh?.headers.get(CACHE_STATUS_HEADER), "hit");
    assert.equal(await afterRefresh?.text(), "<html>refreshed-2</html>");

    // 3. Cross-isolate lock contention: another isolate holds lock and populates cache while this one waits
    const cache2 = makeMemoryCache();
    let waits = 0;
    let crossRenders = 0;
    const keyHe = buildSignedOutCacheUrl(signedOutCacheTarget(req(WWW + "/itinerary?lang=he"))!, "guest", new Date(now).toISOString().slice(0, 10));
    const waitRes = await handleSignedOutPageCache(
      req(WWW + "/itinerary?lang=he"),
      ctx,
      async () => { crossRenders += 1; return htmlResponse("should-not-render"); },
      {
        cache: cache2,
        now: () => now,
        acquireLock: async () => false,
        releaseLock: async () => {},
        sleep: async () => {
          waits += 1;
          if (waits === 1) {
            await cache2.put(keyHe, new Response("<html>from-other-isolate</html>", {
              status: 200,
              headers: { "content-type": "text/html; charset=utf-8", "x-wg-signed-out-stored-at": String(now) },
            }));
          }
        },
      },
    );
    assert.equal(waitRes?.headers.get(CACHE_STATUS_HEADER), "wait-hit");
    assert.equal(await waitRes?.text(), "<html>from-other-isolate</html>");
    assert.equal(crossRenders, 0);
  });
});
