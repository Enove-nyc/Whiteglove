import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  accountCookieName,
  createSessionCookie,
  dataKey,
  accountKey,
  shareKey,
  travelerShareKey,
} from "@/lib/account-core";
import { identityKey } from "@/lib/identity";
import {
  extractTripMeta,
  forgetTripTagMemory,
  formatUtcSyncShort,
  handleTripAppCache,
  parseTripAppRoute,
  patchSyncedAt,
  resolveTripAppCachePlan,
  TRIP_CACHE_STATUS_HEADER,
  TRIP_CACHE_STORED_AT_HEADER,
  TRIP_CACHE_SYNCED_AT_HEADER,
  TRIP_CACHE_TODAY_HEADER,
  TRIP_CACHE_TZ_HEADER,
} from "@/lib/trip-app-cache";
import { forgetPrerenderedManifest } from "@/lib/prerendered-front";
import { formatSyncShort } from "@/lib/trip-wallet-copy";
import { webCookieName } from "@/lib/traveler-identity";

const ORIGIN = "https://www.whitegloveitineraries.com";
const OWNER = "owner@example.com";
const TRAV_A = "alice@example.com";
const TRAV_B = "bob@example.com";
const STAFF = "staff@example.com";
const DOOR_A = "doorA123456";
const DOOR_B = "doorB123456";
const DOOR_TRIP2 = "doorT212345";
const SHARE_I1 = "shareI12345";
const SHARE_I2 = "shareI22345";

function makeRedisMock() {
  const store = new Map<string, string>();
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (!url.startsWith("https://mock-upstash.test")) return origFetch(input, init);
    const parsed = new URL(url);
    const parts = parsed.pathname.replace(/^\/+/, "").split("/").map(decodeURIComponent);
    let cmd: string[];
    if (parts.length === 1 && parts[0] === "" && init?.body) {
      cmd = JSON.parse(String(init.body)) as string[];
    } else {
      cmd = parts;
    }
    const op = (cmd[0] ?? "").toUpperCase();
    if (op === "GET") {
      return new Response(JSON.stringify({ result: store.get(cmd[1]) ?? null }), { status: 200 });
    }
    if (op === "SET") {
      const val = init?.body && parts.length >= 2 && parts[0].toLowerCase() === "set" ? String(init.body) : String(cmd[2] ?? "");
      store.set(cmd[1], val);
      return new Response(JSON.stringify({ result: "OK" }), { status: 200 });
    }
    if (op === "DEL") {
      store.delete(cmd[1]);
      return new Response(JSON.stringify({ result: 1 }), { status: 200 });
    }
    return new Response(JSON.stringify({ result: null }), { status: 200 });
  }) as typeof fetch;

  return {
    store,
    setJson(key: string, value: unknown) {
      store.set(key, JSON.stringify(value));
    },
    getJson<T>(key: string): T | null {
      const raw = store.get(key);
      return raw ? (JSON.parse(raw) as T) : null;
    },
    restore() {
      globalThis.fetch = origFetch;
    },
  };
}

function makeMemoryCache() {
  const map = new Map<string, Response>();
  return {
    map,
    async match(key: string) {
      const found = map.get(key);
      return found ? found.clone() : undefined;
    },
    async put(key: string, response: Response) {
      map.set(key, response.clone());
    },
  };
}

function makeSampleHtml(opts: { label: string; tz?: string; syncedAt: string; lang?: "en" | "es" | "he" }) {
  const tz = opts.tz ?? "America/New_York";
  const lang = opts.lang ?? "en";
  const placeholder = formatUtcSyncShort(opts.syncedAt, lang);
  return (
    `<!doctype html><html><body><div>${opts.label}</div>` +
    `<time datetime="${opts.syncedAt}" dir="auto" aria-hidden="true" data-first-paint="true" style="visibility:hidden">${placeholder}</time>` +
    `<script>self.__next_f.push([1,"{\"tripTimeZone\":\"${tz}\",\"syncedAt\":\"${opts.syncedAt}\"}"])</script></body></html>`
  );
}

function seedFixture(redis: ReturnType<typeof makeRedisMock>, overrides?: { tripUpdatedAt?: string; personal?: boolean; kosher?: boolean; alerts?: Array<{ id: string; acknowledged?: boolean }> }) {
  const personal = overrides?.personal ?? true;
  const tripUpdatedAt = overrides?.tripUpdatedAt ?? "2026-12-20T10:00:00.000Z";
  redis.setJson(accountKey(OWNER), {
    email: OWNER,
    name: "Trip Owner",
    passwordHash: "x",
    salt: "y",
    createdAt: "2026-01-01T00:00:00.000Z",
    team: [{ email: STAFF, status: "active", invitedAt: "2026-01-01T00:00:00.000Z" }],
  });
  redis.setJson(accountKey(TRAV_A), { email: TRAV_A, name: "Alice", passwordHash: "x", salt: "y", createdAt: "2026-01-01T00:00:00.000Z" });
  redis.setJson(accountKey(TRAV_B), { email: TRAV_B, name: "Bob", passwordHash: "x", salt: "y", createdAt: "2026-01-01T00:00:00.000Z" });
  redis.setJson(accountKey(STAFF), { email: STAFF, name: "Staff", teamOwnerEmail: OWNER, passwordHash: "x", salt: "y", createdAt: "2026-01-01T00:00:00.000Z" });
  redis.setJson(`white-glove:app-prefs:${identityKey(OWNER)}`, { kosherFeatures: overrides?.kosher ?? false });

  redis.setJson(dataKey(OWNER), {
    route: [],
    favorites: [],
    updatedAt: tripUpdatedAt,
    activeTripId: "trip-1",
    trips: [
      {
        id: "trip-1",
        name: "Rome Family",
        shareId: SHARE_I1,
        updatedAt: tripUpdatedAt,
        alerts: overrides?.alerts ?? [],
        travelerShares: { "trav-a": DOOR_A, "trav-b": DOOR_B },
        itinerary: {
          title: "Rome Family",
          activities: [],
          travelers: [
            { id: "trav-a", name: "Alice", email: TRAV_A },
            { id: "trav-b", name: "Bob", email: TRAV_B },
          ],
        },
      },
      {
        id: "trip-2",
        name: "Tokyo Business",
        shareId: SHARE_I2,
        updatedAt: tripUpdatedAt,
        alerts: [],
        travelerShares: { "trav-a2": DOOR_TRIP2 },
        itinerary: {
          title: "Tokyo Business",
          activities: [],
          travelers: [{ id: "trav-a2", name: "Alice", email: TRAV_A }],
        },
      },
    ],
  });

  redis.setJson(travelerShareKey(DOOR_A), {
    ownerEmail: OWNER,
    tripId: "trip-1",
    travelerId: "trav-a",
    invitedEmail: personal ? TRAV_A : undefined,
    personal,
  });
  redis.setJson(travelerShareKey(DOOR_B), {
    ownerEmail: OWNER,
    tripId: "trip-1",
    travelerId: "trav-b",
    invitedEmail: TRAV_B,
    personal: true,
  });
  redis.setJson(travelerShareKey(DOOR_TRIP2), {
    ownerEmail: OWNER,
    tripId: "trip-2",
    travelerId: "trav-a2",
    invitedEmail: TRAV_A,
    personal: true,
  });
  redis.setJson(shareKey(SHARE_I1), { ownerEmail: OWNER, kind: "client" });
  redis.setJson(shareKey(SHARE_I2), { ownerEmail: OWNER, kind: "client" });
}

function withEnv(fn: () => Promise<void> | void) {
  return async () => {
    const prev = {
      UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
      UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
      WHITE_GLOVE_SESSION_SECRET: process.env.WHITE_GLOVE_SESSION_SECRET,
      WGI_IDENTITY_SECRET: process.env.WGI_IDENTITY_SECRET,
      WGI_TRAVELER_CODES: process.env.WGI_TRAVELER_CODES,
    };
    process.env.UPSTASH_REDIS_REST_URL = "https://mock-upstash.test";
    process.env.UPSTASH_REDIS_REST_TOKEN = "mock-token";
    process.env.WHITE_GLOVE_SESSION_SECRET = "test-session-secret-phase3c";
    process.env.WGI_IDENTITY_SECRET = "test-identity-secret-phase3c";
    process.env.WGI_TRAVELER_CODES = "0";
    forgetTripTagMemory();
    forgetPrerenderedManifest();
    try {
      await fn();
    } finally {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      forgetTripTagMemory();
      forgetPrerenderedManifest();
    }
  };
}

test("parseTripAppRoute accepts valid /t and /i HTML routes and rejects ineligible requests", () => {
  assert.deepEqual(
    parseTripAppRoute(new Request(`${ORIGIN}/t/${DOOR_A}/app?lang=he&screen=messages`)),
    { kind: "t", shareId: DOOR_A, lang: "he", screen: "messages" },
  );
  assert.deepEqual(
    parseTripAppRoute(new Request(`${ORIGIN}/i/${SHARE_I1}/app`)),
    { kind: "i", shareId: SHARE_I1, lang: "en", screen: "" },
  );
  assert.equal(parseTripAppRoute(new Request(`${ORIGIN}/i/12345678/app`)), null); // sample trip
  assert.equal(parseTripAppRoute(new Request(`${ORIGIN}/t/${DOOR_A}/app`, { method: "POST" })), null);
  assert.equal(parseTripAppRoute(new Request(`${ORIGIN}/t/${DOOR_A}/app`, { headers: { rsc: "1" } })), null);
  assert.equal(parseTripAppRoute(new Request(`${ORIGIN}/t/${DOOR_A}/app?_rsc=abc`)), null);
  assert.equal(parseTripAppRoute(new Request(`${ORIGIN}/t/${DOOR_A}/app?foo=bar`)), null);
  assert.equal(parseTripAppRoute(new Request(`${ORIGIN}/t/${DOOR_A}/who`)), null);
});

test("formatUtcSyncShort matches formatSyncShort(iso, lang, false) in en, es, he and patchSyncedAt updates both ISO and placeholder", () => {
  const oldIso = "2026-12-20T12:15:00.000Z";
  const newIso = "2026-12-20T14:42:00.000Z";
  for (const lang of ["en", "es", "he"] as const) {
    assert.equal(formatUtcSyncShort(oldIso, lang), formatSyncShort(oldIso, lang, false));
    assert.equal(formatUtcSyncShort(newIso, lang), formatSyncShort(newIso, lang, false));
    const html = makeSampleHtml({ label: "Alice Trip", syncedAt: oldIso, lang });
    const meta = extractTripMeta(html);
    assert.deepEqual(meta, { tripTimeZone: "America/New_York", syncedAt: oldIso });
    const patched = patchSyncedAt(html, oldIso, newIso, lang);
    assert.ok(!patched.includes(oldIso), "old ISO should be replaced");
    assert.ok(patched.includes(`datetime="${newIso}"`), "datetime attribute should be updated");
    assert.ok(patched.includes(`>${formatUtcSyncShort(newIso, lang)}</time>`), "hidden placeholder should match LocalTime SSR");
  }
});

test("cross-traveler, cross-trip, signed-out, and revoked isolation", withEnv(async () => {
  const redis = makeRedisMock();
  seedFixture(redis);
  const cache = makeMemoryCache();
  const pending: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => { pending.push(p); } };
  const cookieA = `${accountCookieName()}=${createSessionCookie(TRAV_A)}`;
  const cookieB = `${accountCookieName()}=${createSessionCookie(TRAV_B)}`;
  const cookieOwner = `${accountCookieName()}=${createSessionCookie(OWNER)}`;

  try {
    // 1. Signed-out visitor NEVER touches cache
    let renders = 0;
    const signedOut = await handleTripAppCache(
      new Request(`${ORIGIN}/t/${DOOR_A}/app`),
      { CF_VERSION_METADATA: { id: "v1" } },
      ctx,
      async () => { renders++; return new Response("should-not-run"); },
      { cache, now: () => new Date("2026-12-20T12:00:00.000Z") },
    );
    assert.equal(signedOut, null);
    assert.equal(renders, 0);

    // 2. Tampered session cookie NEVER touches cache
    const tampered = await resolveTripAppCachePlan(
      new Request(`${ORIGIN}/t/${DOOR_A}/app`, { headers: { cookie: `${accountCookieName()}=forged.sig` } }),
      "v1",
    );
    assert.equal(tampered, null);

    // 3. Traveler A loads /t/doorA/app -> miss, stored under Alice's key
    const resA1 = await handleTripAppCache(
      new Request(`${ORIGIN}/t/${DOOR_A}/app`, { headers: { cookie: cookieA } }),
      { CF_VERSION_METADATA: { id: "v1" } },
      ctx,
      async () => {
        renders++;
        return new Response(makeSampleHtml({ label: "ALICE-SECRET-DATA", syncedAt: "2026-12-20T12:00:00.000Z" }), {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      },
      { cache, now: () => new Date("2026-12-20T12:00:00.000Z") },
    );
    assert.ok(resA1);
    assert.equal(resA1.headers.get(TRIP_CACHE_STATUS_HEADER), "miss");
    await Promise.all(pending.splice(0));

    // 4. Traveler B tries Traveler A's door -> MUST return null (never Alice's cache!)
    const resBOnA = await handleTripAppCache(
      new Request(`${ORIGIN}/t/${DOOR_A}/app`, { headers: { cookie: cookieB } }),
      { CF_VERSION_METADATA: { id: "v1" } },
      ctx,
      async () => { renders++; return new Response("should-not-run"); },
      { cache, now: () => new Date("2026-12-20T12:05:00.000Z") },
    );
    assert.equal(resBOnA, null);

    // 5. Traveler B on their own door gets a distinct key and NEVER sees Alice's HTML
    const planA = await resolveTripAppCachePlan(new Request(`${ORIGIN}/t/${DOOR_A}/app`, { headers: { cookie: cookieA } }), "v1");
    const planB = await resolveTripAppCachePlan(new Request(`${ORIGIN}/t/${DOOR_B}/app`, { headers: { cookie: cookieB } }), "v1");
    const planOwner = await resolveTripAppCachePlan(new Request(`${ORIGIN}/t/${DOOR_A}/app`, { headers: { cookie: cookieOwner } }), "v1");
    const planTrip2 = await resolveTripAppCachePlan(new Request(`${ORIGIN}/t/${DOOR_TRIP2}/app`, { headers: { cookie: cookieA } }), "v1");
    assert.ok(planA && planB && planOwner && planTrip2);
    assert.equal(new Set([planA.cacheKeyUrl, planB.cacheKeyUrl, planOwner.cacheKeyUrl, planTrip2.cacheKeyUrl]).size, 4);

    // 6. Traveler A revisits 5 minutes later -> HIT, internal headers stripped, private cache-control, patched syncedAt
    const resA2 = await handleTripAppCache(
      new Request(`${ORIGIN}/t/${DOOR_A}/app`, { headers: { cookie: cookieA } }),
      { CF_VERSION_METADATA: { id: "v1" } },
      ctx,
      async () => { renders++; return new Response("should-not-run-on-hit"); },
      { cache, now: () => new Date("2026-12-20T12:05:00.000Z") },
    );
    assert.ok(resA2);
    assert.equal(renders, 1);
    assert.equal(resA2.headers.get(TRIP_CACHE_STATUS_HEADER), "hit");
    assert.equal(resA2.headers.get("cache-control"), "private, no-cache, no-store, max-age=0, must-revalidate");
    assert.equal(resA2.headers.get(TRIP_CACHE_STORED_AT_HEADER), null);
    assert.equal(resA2.headers.get(TRIP_CACHE_TZ_HEADER), null);
    assert.equal(resA2.headers.get(TRIP_CACHE_TODAY_HEADER), null);
    assert.equal(resA2.headers.get(TRIP_CACHE_SYNCED_AT_HEADER), null);
    const bodyA2 = await resA2.text();
    assert.ok(bodyA2.includes("ALICE-SECRET-DATA"));
    assert.ok(bodyA2.includes("2026-12-20T12:05:00.000Z"));
    assert.ok(!bodyA2.includes("2026-12-20T12:00:00.000Z"));

    // 7. Side effect: share-opens recorded for Traveler A on hit
    await Promise.all(pending.splice(0));
    const opens = redis.getJson<{ firstOpenedAt?: string; lastOpenedAt?: string }>(`white-glove:share-opens:${DOOR_A}`);
    assert.equal(opens?.firstOpenedAt, "2026-12-20T12:05:00.000Z");
    assert.equal(opens?.lastOpenedAt, "2026-12-20T12:05:00.000Z");

    // 8. Owner & active staff hits do NOT overwrite share-opens
    const resOwner1 = await handleTripAppCache(
      new Request(`${ORIGIN}/t/${DOOR_A}/app`, { headers: { cookie: cookieOwner } }),
      { CF_VERSION_METADATA: { id: "v1" } },
      ctx,
      async () => new Response(makeSampleHtml({ label: "OWNER-VIEW", syncedAt: "2026-12-20T12:06:00.000Z" }), {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
      { cache, now: () => new Date("2026-12-20T12:06:00.000Z") },
    );
    assert.ok(resOwner1);
    await Promise.all(pending.splice(0));
    const resOwner2 = await handleTripAppCache(
      new Request(`${ORIGIN}/t/${DOOR_A}/app`, { headers: { cookie: cookieOwner } }),
      { CF_VERSION_METADATA: { id: "v1" } },
      ctx,
      async () => { throw new Error("owner hit expected"); },
      { cache, now: () => new Date("2026-12-20T12:07:00.000Z") },
    );
    assert.equal(resOwner2?.headers.get(TRIP_CACHE_STATUS_HEADER), "hit");
    await Promise.all(pending.splice(0));
    const opensAfterOwner = redis.getJson<{ lastOpenedAt?: string }>(`white-glove:share-opens:${DOOR_A}`);
    assert.equal(opensAfterOwner?.lastOpenedAt, "2026-12-20T12:05:00.000Z");

    // 9. Revoking the share immediately denies cache access
    redis.store.delete(travelerShareKey(DOOR_A));
    const revoked = await resolveTripAppCachePlan(new Request(`${ORIGIN}/t/${DOOR_A}/app`, { headers: { cookie: cookieA } }), "v1");
    assert.equal(revoked, null);
  } finally {
    redis.restore();
  }
}));

test("non-private-invite advisor /t trip bypasses cache so checkTripFlightStatus and brand/plan/payment run fresh", withEnv(async () => {
  const redis = makeRedisMock();
  seedFixture(redis, { personal: false });
  try {
    const cookieA = `${accountCookieName()}=${createSessionCookie(TRAV_A)}`;
    const plan = await resolveTripAppCachePlan(new Request(`${ORIGIN}/t/${DOOR_A}/app`, { headers: { cookie: cookieA } }), "v1");
    assert.equal(plan, null);
  } finally {
    redis.restore();
  }
}));

test("time-in-HTML: midnight rollover in tripTimeZone forces a cache miss", withEnv(async () => {
  const redis = makeRedisMock();
  seedFixture(redis);
  const cache = makeMemoryCache();
  const pending: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => { pending.push(p); } };
  const cookieA = `${accountCookieName()}=${createSessionCookie(TRAV_A)}`;

  try {
    let renders = 0;
    // 2026-12-20 23:55 America/New_York = 2026-12-21T04:55:00.000Z
    const beforeMidnight = new Date("2026-12-21T04:55:00.000Z");
    const r1 = await handleTripAppCache(
      new Request(`${ORIGIN}/t/${DOOR_A}/app`, { headers: { cookie: cookieA } }),
      { CF_VERSION_METADATA: { id: "v1" } },
      ctx,
      async () => {
        renders++;
        return new Response(makeSampleHtml({ label: "DAY-DEC-20", tz: "America/New_York", syncedAt: beforeMidnight.toISOString() }), {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      },
      { cache, now: () => beforeMidnight },
    );
    assert.equal(r1?.headers.get(TRIP_CACHE_STATUS_HEADER), "miss");
    await Promise.all(pending.splice(0));

    // 10 minutes later: 2026-12-21 00:05 America/New_York = 2026-12-21T05:05:00.000Z -> MUST MISS!
    const afterMidnight = new Date("2026-12-21T05:05:00.000Z");
    const r2 = await handleTripAppCache(
      new Request(`${ORIGIN}/t/${DOOR_A}/app`, { headers: { cookie: cookieA } }),
      { CF_VERSION_METADATA: { id: "v1" } },
      ctx,
      async () => {
        renders++;
        return new Response(makeSampleHtml({ label: "DAY-DEC-21", tz: "America/New_York", syncedAt: afterMidnight.toISOString() }), {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      },
      { cache, now: () => afterMidnight },
    );
    assert.equal(r2?.headers.get(TRIP_CACHE_STATUS_HEADER), "miss");
    assert.equal(renders, 2);
    assert.ok((await r2!.text()).includes("DAY-DEC-21"));
  } finally {
    redis.restore();
  }
}));

test("trip edit, prefs change, D1 revalidation tag, and D1 error invalidate cache immediately", withEnv(async () => {
  const redis = makeRedisMock();
  seedFixture(redis);
  const cache = makeMemoryCache();
  const pending: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => { pending.push(p); } };
  const cookieA = `${accountCookieName()}=${createSessionCookie(TRAV_A)}`;

  try {
    const t0 = new Date("2026-12-20T12:00:00.000Z");
    const p1 = await resolveTripAppCachePlan(new Request(`${ORIGIN}/t/${DOOR_A}/app`, { headers: { cookie: cookieA } }), "v1");
    seedFixture(redis, { tripUpdatedAt: "2026-12-20T12:01:00.000Z" });
    const p2 = await resolveTripAppCachePlan(new Request(`${ORIGIN}/t/${DOOR_A}/app`, { headers: { cookie: cookieA } }), "v1");
    seedFixture(redis, { tripUpdatedAt: "2026-12-20T12:01:00.000Z", kosher: true });
    const p3 = await resolveTripAppCachePlan(new Request(`${ORIGIN}/t/${DOOR_A}/app`, { headers: { cookie: cookieA } }), "v1");
    assert.ok(p1 && p2 && p3);
    assert.equal(new Set([p1.cacheKeyUrl, p2.cacheKeyUrl, p3.cacheKeyUrl]).size, 3);

    // Populate cache with D1 returning no newer tags
    const manifestAssets = {
      async fetch() {
        return new Response(JSON.stringify({ buildId: "build-1", builtAt: t0.getTime() - 10_000, pages: {} }), { status: 200 });
      },
    };
    let d1Rows: unknown[][] = [];
    let d1ShouldThrow = false;
    const fakeD1 = {
      prepare() {
        return {
          bind() {
            return {
              async raw() {
                if (d1ShouldThrow) throw new Error("D1 down");
                return d1Rows;
              },
            };
          },
        };
      },
    };

    let renders = 0;
    const render = async () => {
      renders++;
      return new Response(makeSampleHtml({ label: `RENDER-${renders}`, syncedAt: t0.toISOString() }), {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    };

    const r1 = await handleTripAppCache(
      new Request(`${ORIGIN}/t/${DOOR_A}/app`, { headers: { cookie: cookieA } }),
      { CF_VERSION_METADATA: { id: "v1" }, ASSETS: manifestAssets, NEXT_TAG_CACHE_D1: fakeD1 },
      ctx,
      render,
      { cache, now: () => t0 },
    );
    assert.equal(r1?.headers.get(TRIP_CACHE_STATUS_HEADER), "miss");
    await Promise.all(pending.splice(0));

    // Admin marks planner-assumptions tag after storedAt -> MUST MISS
    forgetTripTagMemory();
    d1Rows = [["build-1/planner-assumptions", t0.getTime() + 1000, null]];
    const r2 = await handleTripAppCache(
      new Request(`${ORIGIN}/t/${DOOR_A}/app`, { headers: { cookie: cookieA } }),
      { CF_VERSION_METADATA: { id: "v1" }, ASSETS: manifestAssets, NEXT_TAG_CACHE_D1: fakeD1 },
      ctx,
      render,
      { cache, now: () => new Date(t0.getTime() + 2000) },
    );
    assert.equal(r2?.headers.get(TRIP_CACHE_STATUS_HEADER), "miss");
    assert.equal(renders, 2);
    await Promise.all(pending.splice(0));

    // D1 error -> MUST fail-safe to miss
    forgetTripTagMemory();
    d1ShouldThrow = true;
    const r3 = await handleTripAppCache(
      new Request(`${ORIGIN}/t/${DOOR_A}/app`, { headers: { cookie: cookieA } }),
      { CF_VERSION_METADATA: { id: "v1" }, ASSETS: manifestAssets, NEXT_TAG_CACHE_D1: fakeD1 },
      ctx,
      render,
      { cache, now: () => new Date(t0.getTime() + 4000) },
    );
    assert.equal(r3?.headers.get(TRIP_CACHE_STATUS_HEADER), "miss");
    assert.equal(renders, 3);
  } finally {
    redis.restore();
  }
}));

test("response with Set-Cookie is never cached", withEnv(async () => {
  const redis = makeRedisMock();
  seedFixture(redis);
  const cache = makeMemoryCache();
  const pending: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => { pending.push(p); } };
  const cookieA = `${accountCookieName()}=${createSessionCookie(TRAV_A)}`;
  try {
    const res = await handleTripAppCache(
      new Request(`${ORIGIN}/t/${DOOR_A}/app`, { headers: { cookie: cookieA } }),
      { CF_VERSION_METADATA: { id: "v1" } },
      ctx,
      async () => new Response(makeSampleHtml({ label: "WITH-COOKIE", syncedAt: "2026-12-20T12:00:00.000Z" }), {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8", "set-cookie": "foo=bar; Path=/" },
      }),
      { cache, now: () => new Date("2026-12-20T12:00:00.000Z") },
    );
    assert.ok(res);
    await Promise.all(pending.splice(0));
    assert.equal(cache.map.size, 0);
  } finally {
    redis.restore();
  }
}));


test("personal-code door cookie rejection on forged cookie and /i/<share>/app isolation", withEnv(async () => {
  process.env.WGI_TRAVELER_CODES = "1";
  const redis = makeRedisMock();
  seedFixture(redis);
  try {
    // Forged door cookie at Alice's door MUST be rejected
    const doorCookieName = await webCookieName(DOOR_A);
    const forged = await resolveTripAppCachePlan(
      new Request(`${ORIGIN}/t/${DOOR_A}/app`, { headers: { cookie: `${doorCookieName}=forged.token` } }),
      "v1",
    );
    assert.equal(forged, null);

    // /i/<share>/app: signed-out rejected, signed-in distinct per trip and per viewer
    const iSignedOut = await resolveTripAppCachePlan(new Request(`${ORIGIN}/i/${SHARE_I1}/app`), "v1");
    assert.equal(iSignedOut, null);
    const cookieA = `${accountCookieName()}=${createSessionCookie(TRAV_A)}`;
    const cookieB = `${accountCookieName()}=${createSessionCookie(TRAV_B)}`;
    const i1A = await resolveTripAppCachePlan(new Request(`${ORIGIN}/i/${SHARE_I1}/app`, { headers: { cookie: cookieA } }), "v1");
    const i1B = await resolveTripAppCachePlan(new Request(`${ORIGIN}/i/${SHARE_I1}/app`, { headers: { cookie: cookieB } }), "v1");
    const i2A = await resolveTripAppCachePlan(new Request(`${ORIGIN}/i/${SHARE_I2}/app`, { headers: { cookie: cookieA } }), "v1");
    assert.ok(i1A && i1B && i2A);
    assert.equal(new Set([i1A.cacheKeyUrl, i1B.cacheKeyUrl, i2A.cacheKeyUrl]).size, 3);
  } finally {
    redis.restore();
  }
}));

test("thin import guard: lib/trip-app-cache.ts does not import heavy server modules or Next", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "lib/trip-app-cache.ts"), "utf8");
  const imports = [...src.matchAll(/^\s*import[\s\S]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
  for (const spec of imports) {
    for (const forbidden of ["account-store", "data/itinerary", "sample-itinerary", "kosher-zmanim", "tz-lookup", "next/"]) {
      assert.ok(!spec.includes(forbidden), `lib/trip-app-cache.ts must not import ${forbidden} (found ${spec})`);
    }
    assert.notEqual(spec, "./site-brand", "lib/trip-app-cache.ts must import ./site-brand-core, not ./site-brand (next/headers)");
  }
});
