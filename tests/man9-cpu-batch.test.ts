import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import { clearAccountMeCache, fetchAccountMe } from "@/lib/account-me-client";
import { isAdminHost, isScannerPath, rejectAdminScanner } from "@/lib/admin-scanner-guard";
import { edgeCacheDecision } from "@/lib/edge-page-cache";
import { isLightTripRequest } from "@/lib/light-trip-api";
import { serveAccountCommentsGet, serveAccountFavoritesGet, serveAccountSharedGet, serveAccountVotesGet } from "@/lib/light-itinerary-social";
import { serveAccountMe } from "@/lib/light-account-me";
import { serveAccountTripsGet } from "@/lib/light-trips-api";
import { serveLightWho } from "@/lib/light-who-api";

const WWW = "https://www.whitegloveitineraries.com";
const ADMIN = "https://admin.whitegloveitineraries.com";

describe("1. /api/account/me dedupe and light signed-in path", () => {
  const realFetch = globalThis.fetch;
  beforeEach(() => clearAccountMeCache());
  afterEach(() => {
    globalThis.fetch = realFetch;
    clearAccountMeCache();
  });

  it("deduplicates concurrent /api/account/me calls into one fetch and resets on clear", async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      return new Response(JSON.stringify({ signedIn: true, plan: "free" }), { status: 200 });
    }) as typeof fetch;

    const [a, b, c] = await Promise.all([fetchAccountMe(), fetchAccountMe(), fetchAccountMe()]);
    assert.equal(calls, 1);
    assert.equal(a?.signedIn, true);
    assert.equal(b?.signedIn, true);
    assert.equal(c?.signedIn, true);

    clearAccountMeCache();
    await fetchAccountMe();
    assert.equal(calls, 2);
  });

  it("Navbar, IdleLogout, useSavedPlaces and use-signed-in all share fetchAccountMe", () => {
    for (const file of [
      "components/Navbar.tsx",
      "components/IdleLogout.tsx",
      "components/useSavedPlaces.tsx",
      "lib/use-signed-in.ts",
    ]) {
      const src = readFileSync(file, "utf8");
      assert.match(src, /fetchAccountMe\(/, file + " should use fetchAccountMe");
      assert.doesNotMatch(src, /fetch\("\/api\/account\/me"/, file + " still calls fetch('/api/account/me') directly");
    }
  });

  it("light-trip-api routes GET /api/account/me and serveAccountMe answers signed-out shape when cookie is invalid", async () => {
    assert.equal(isLightTripRequest(new Request(WWW + "/api/account/me")), true);
    const res = await serveAccountMe(new Request(WWW + "/api/account/me", { headers: { cookie: "white_glove_account=bad" } }));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store, max-age=0");
    const body = (await res.json()) as { signedIn: boolean; plan: string; paid: boolean };
    assert.equal(body.signedIn, false);
    assert.equal(body.plan, "free");
    assert.equal(body.paid, false);
  });
});

describe("2 & 5. Unneeded RSC prefetches disabled and /i/<share>/print edge-cached", () => {
  it("disables prefetch on share print link, nav links, footer links, and /privacy?app=1 links", () => {
    assert.match(readFileSync("components/SharedItineraryActions.tsx", "utf8"), /\/print[\s\S]{0,80}prefetch=\{false\}/);
    const nav = readFileSync("components/Navbar.tsx", "utf8");
    assert.match(nav, /href="\/itinerary" prefetch=\{false\}/);
    assert.match(nav, /href="\/sample-itineraries" prefetch=\{false\}/);
    assert.match(nav, /href="\/assistant"\s+prefetch=\{false\}/);
    assert.match(readFileSync("components/Footer.tsx", "utf8"), /prefetch=\{false\}/);
    assert.match(readFileSync("app/app/settings/page.tsx", "utf8"), /href="\/privacy\?app=1#account-deletion" prefetch=\{false\}/);
    assert.match(readFileSync("components/page-views/AppHomeView.tsx", "utf8"), /prefetch=\{false\}/);
    assert.match(readFileSync("components/companion/FamilyTripShell.tsx", "utf8"), /href="\/privacy\?app=1" prefetch=\{false\}/);
  });

  it("edgeCacheDecision allows signed-out /i/<share>/print HTML on www and bypasses signed-in or query", () => {
    const ok = edgeCacheDecision(
      new Request(WWW + "/i/abc123XYZ/print", { headers: { accept: "text/html" } }),
      "v1",
    );
    assert.equal(ok.reason, "eligible");
    assert.ok(ok.key);

    const signedIn = edgeCacheDecision(
      new Request(WWW + "/i/abc123XYZ/print", { headers: { accept: "text/html", cookie: "white_glove_account=x" } }),
      "v1",
    );
    assert.equal(signedIn.key, null);
    assert.equal(signedIn.reason, "cookie");

    const rsc = edgeCacheDecision(
      new Request(WWW + "/i/abc123XYZ/print?_rsc=abc", { headers: { accept: "text/html" } }),
      "v1",
    );
    assert.equal(rsc.key, null);
    assert.equal(rsc.reason, "query");
  });
});

describe("3. /api/trip-identity/who cached fast path and cheap 404", () => {
  const prevCodes = process.env.WGI_TRAVELER_CODES;
  const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
  const prevTok = process.env.UPSTASH_REDIS_REST_TOKEN;

  beforeEach(() => {
    process.env.WGI_TRAVELER_CODES = "1";
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  });
  afterEach(() => {
    if (prevCodes === undefined) delete process.env.WGI_TRAVELER_CODES; else process.env.WGI_TRAVELER_CODES = prevCodes;
    if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL; else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
    if (prevTok === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN; else process.env.UPSTASH_REDIS_REST_TOKEN = prevTok;
  });

  it("answers 400 for invalid share shape and 404 for unknown share without loading traveler-identity", async () => {
    const bad = await serveLightWho(new Request(WWW + "/api/trip-identity/who?share=bad!"));
    assert.equal(bad.status, 400);
    const missing = await serveLightWho(new Request(WWW + "/api/trip-identity/who?share=zzzzzzzzzzzz"));
    assert.equal(missing.status, 404);
  });
});

describe("4. Light GET paths for comments, shared, votes, favorites", () => {
  it("registers all four GET routes in light-trip-api and enforces missing share / auth", async () => {
    for (const p of [
      "/api/account/itinerary/comments",
      "/api/account/itinerary/shared",
      "/api/account/itinerary/votes",
      "/api/account/itinerary/favorites",
    ]) {
      assert.equal(isLightTripRequest(new Request(WWW + p + "?share=abc")), true, p + " GET should be light");
      assert.equal(isLightTripRequest(new Request(WWW + p + "?share=abc", { method: "POST" })), false, p + " POST stays in Next");
    }

    assert.equal((await serveAccountCommentsGet(new Request(WWW + "/api/account/itinerary/comments"))).status, 400);
    assert.equal((await serveAccountVotesGet(new Request(WWW + "/api/account/itinerary/votes"))).status, 400);
    assert.equal((await serveAccountFavoritesGet(new Request(WWW + "/api/account/itinerary/favorites"))).status, 400);
    assert.equal((await serveAccountSharedGet(new Request(WWW + "/api/account/itinerary/shared"))).status, 400);
    assert.equal((await serveAccountSharedGet(new Request(WWW + "/api/account/itinerary/shared?share=abc"))).status, 401);
  });
});

describe("6. Admin scanner guard rejects probes before Next loads", () => {
  it("identifies admin host and scanner paths while sparing real admin routes and www", () => {
    assert.equal(isAdminHost("admin.whitegloveitineraries.com"), true);
    assert.equal(isAdminHost("www.whitegloveitineraries.com"), false);

    for (const p of ["/.env", "/.env.production", "/env.json", "/.git/config", "/_next/static/chunks/abc.js.map", "/wp-login.php", "/phpmyadmin/index.php", "/site/.git/config"]) {
      assert.equal(isScannerPath(p), true, p + " should be rejected");
      const res = rejectAdminScanner(new Request(ADMIN + p));
      assert.equal(res?.status, 404, ADMIN + p + " should get 404");
      assert.equal(rejectAdminScanner(new Request(WWW + p)), null, "www is not affected");
    }

    for (const ok of ["/", "/login", "/accounts", "/settings", "/_next/static/chunks/abc.js", "/api/auth/providers"]) {
      assert.equal(isScannerPath(ok), false, ok + " must not be blocked");
      assert.equal(rejectAdminScanner(new Request(ADMIN + ok)), null);
    }
  });
});

describe("7. Added scope: GET /api/account/trips light path & MobileBottomBar prefetch={false} (N580-2)", () => {
  it("routes GET /api/account/trips on the light path and leaves POST in Next", async () => {
    assert.equal(isLightTripRequest(new Request(WWW + "/api/account/trips")), true);
    assert.equal(isLightTripRequest(new Request(WWW + "/api/account/trips", { method: "POST" })), false);
    const res = await serveAccountTripsGet(new Request(WWW + "/api/account/trips"));
    assert.equal(res.status, 401);
  });

  it("disables RSC prefetch on MobileBottomBar links (prevents N580-2 background 503s on /delete-account)", () => {
    assert.match(readFileSync("components/MobileBottomBar.tsx", "utf8"), /<Link key=\{item\.key\} href=\{item\.href\} prefetch=\{false\}/);
  });
});

describe("8. who 404 repeats answered from isolate memory", () => {
  it("remembers a miss for 30 s and forgets it afterwards", async () => {
    const { rememberWhoMiss, isRememberedWhoMiss, clearWhoMisses, whoNotFoundResponse } = await import("@/lib/who-miss-memory");
    clearWhoMisses();
    assert.equal(isRememberedWhoMiss("nonexistent9999", 1_000), false);
    rememberWhoMiss("nonexistent9999", 1_000);
    assert.equal(isRememberedWhoMiss("nonexistent9999", 20_000), true);
    assert.equal(isRememberedWhoMiss("someothershare", 20_000), false);
    assert.equal(isRememberedWhoMiss("nonexistent9999", 31_001), false);
    const res = whoNotFoundResponse();
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: "code-not-recognized", message: "This trip link is not active." });
  });

  it("checks the remembered miss before loading lib/light-who-api.ts", () => {
    const src = readFileSync("lib/light-trip-api.ts", "utf8");
    const mem = src.indexOf("isRememberedWhoMiss(share)");
    const load = src.indexOf('await import("./light-who-api")');
    assert.ok(mem > 0 && load > mem, "memory check must come before the light-who-api import");
    assert.match(readFileSync("lib/light-who-api.ts", "utf8"), /rememberWhoMiss\(share\)/);
  });
});

describe("9. P582-01: repeat who 404 from the edge cache keeps private, no-store and Vary", () => {
  const prevCodes = process.env.WGI_TRAVELER_CODES;
  const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
  const prevTok = process.env.UPSTASH_REDIS_REST_TOKEN;
  const g = globalThis as unknown as { caches?: unknown };
  const prevCaches = g.caches;

  beforeEach(() => {
    process.env.WGI_TRAVELER_CODES = "1";
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  });
  afterEach(() => {
    if (prevCodes === undefined) delete process.env.WGI_TRAVELER_CODES; else process.env.WGI_TRAVELER_CODES = prevCodes;
    if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL; else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
    if (prevTok === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN; else process.env.UPSTASH_REDIS_REST_TOKEN = prevTok;
    if (prevCaches === undefined) delete g.caches; else g.caches = prevCaches;
  });

  function fakeCache() {
    const store = new Map<string, Response>();
    return {
      store,
      async match(key: Request | string) {
        const hit = store.get(String(key));
        return hit ? hit.clone() : undefined;
      },
      async put(key: Request | string, response: Response) {
        store.set(String(key), response);
      },
    };
  }

  it("answers the first 404 and every edge-cache repeat with private, no-store and Vary: Authorization, Cookie", async () => {
    const cache = fakeCache();
    g.caches = { default: cache };
    const url = WWW + "/api/trip-identity/who?share=p582freshunknown1";
    const first = await serveLightWho(new Request(url));
    assert.equal(first.status, 404);
    assert.equal(first.headers.get("cache-control"), "private, no-store");
    assert.equal(first.headers.get("vary"), "Authorization, Cookie");
    assert.equal(cache.store.size, 1, "the first 404 is stored in the edge cache");
    const body = await first.text();
    for (let i = 0; i < 3; i++) {
      const repeat = await serveLightWho(new Request(url));
      assert.equal(repeat.status, 404);
      assert.equal(await repeat.text(), body);
      assert.equal(repeat.headers.get("cache-control"), "private, no-store", "repeat " + (i + 1));
      assert.equal(repeat.headers.get("vary"), "Authorization, Cookie", "repeat " + (i + 1));
    }
  });

  it("adds Vary: Authorization, Cookie when an edge-cached answer was stored without it", async () => {
    const cache = fakeCache();
    g.caches = { default: cache };
    cache.store.set(
      "https://who-cache.internal/v1/p582freshunknown2",
      new Response(JSON.stringify({ error: "code-not-recognized", message: "This trip link is not active." }), {
        status: 404,
        headers: { "content-type": "application/json", "cache-control": "public, max-age=30" },
      }),
    );
    const res = await serveLightWho(new Request(WWW + "/api/trip-identity/who?share=p582freshunknown2"));
    assert.equal(res.status, 404);
    assert.equal(res.headers.get("cache-control"), "private, no-store");
    assert.equal(res.headers.get("vary"), "Authorization, Cookie");
  });
});
