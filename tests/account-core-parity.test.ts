/**
 * The thin account core (lib/account-core.ts) against the old import path
 * (lib/account-store.ts), end to end against a real redis-server behind an
 * Upstash-shaped loopback. Skipped when no redis-server is installed. Nothing
 * here touches production.
 *
 * Phase 3b moved session validation, sign-in, logout and the trip reads the
 * identity APIs use out of lib/account-store so those routes stop loading the
 * whole product (and kosher-zmanim) on a cold request. Every answer must stay
 * exactly what it was: the same functions, the same cookies, the same lockout
 * counts.
 */
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { createHmac, pbkdf2Sync } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { NextRequest } from "next/server";
import { redisServerAvailable, startLoopback, type Loopback } from "./helpers/upstash-loopback";

const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolveOriginal = loader._resolveFilename;
loader._resolveFilename = function (request: string, ...rest: unknown[]) {
  return request === "server-only" ? path.join(__dirname, "helpers", "empty-module.cjs") : resolveOriginal.call(this, request, ...rest);
};

const available = redisServerAvailable();
const OWNER = "org@example.com";
const DINA = "dina@example.com";
const NEWBIE = "newbie@example.com";
const TRIP_SHARE = "CORESHAREaaaa1111";
const TRIP2_SHARE = "CORETWObbbb2222";
const DINA_DOOR = "COREDOORcccc3333dddd";
const PASSWORD = "Correct-horse-9";
const SECRET = "test-session-secret-0123456789abcdef";

/** Every function lib/account-core exports, which lib/account-store must re-export as the same object. */
const SHARED = [
  "accountCookieName", "createSessionCookie", "readSessionEmail", "hasAccountStorage", "getAccountRecord", "verifyAccountStatus",
  "getAccountData", "getCurrentAccountData", "getCurrentAccountSummary", "summarizeAccount", "withTrips", "resolveTripShare",
  "getTripForIdentity", "ensurePersonalTravelerShare", "renameTripTraveler", "getShareOwnerEmail",
] as const;

let lb: Loopback;
let store: typeof import("../lib/account-store");
let core: typeof import("../lib/account-core");
let L: typeof import("../lib/traveler-identity");

function account(email: string, verified = true) {
  const salt = "b".repeat(32);
  return { email, identityKind: "email", name: email.split("@")[0], salt, passwordHash: pbkdf2Sync(PASSWORD, salt, 120_000, 64, "sha256").toString("hex"), createdAt: "2026-11-01T00:00:00.000Z", ...(verified ? { verifiedAt: "2026-11-01T00:00:00.000Z" } : {}) };
}
async function seed() {
  const now = "2026-12-01T00:00:00.000Z";
  const itin = (title: string, travelers: unknown[]) => ({ title, startDate: "2027-01-10", endDate: "2027-01-20", travelers, days: [], flights: [], lodging: [], activities: [] });
  const trips = [
    { id: "trip1", name: "Rome", shareId: TRIP_SHARE, route: [], createdAt: now, updatedAt: now, travelerShares: { t1: DINA_DOOR },
      itinerary: itin("Rome", [{ id: "t1", name: "Dina Cohen", email: DINA, hasOwnAccess: true }, { id: "t2", name: "Moshe Cohen" }, { id: "t3", name: "Avi Levi" }]) },
    { id: "trip2", name: "Paris", shareId: TRIP2_SHARE, route: [], createdAt: now, updatedAt: now, itinerary: itin("Paris", [{ id: "p1", name: "Sara Katz" }]) },
  ];
  await lb.raw(["SET", `white-glove:account:${OWNER}`, JSON.stringify(account(OWNER))]);
  await lb.raw(["SET", `white-glove:account:${DINA}`, JSON.stringify(account(DINA))]);
  await lb.raw(["SET", `white-glove:account:${NEWBIE}`, JSON.stringify(account(NEWBIE, false))]);
  await lb.raw(["SET", `white-glove:account-data:${OWNER}`, JSON.stringify({ route: [{ id: "r1" }], favorites: [], trips, activeTripId: "trip1", updatedAt: now })]);
  await lb.raw(["SET", `white-glove:account-data:${DINA}`, JSON.stringify({ route: [], favorites: [{ id: "f1" }], updatedAt: now })]);
  await lb.raw(["SET", `white-glove:itinerary-share:${TRIP_SHARE}`, JSON.stringify({ ownerEmail: OWNER, kind: "client" })]);
  await lb.raw(["SET", `white-glove:itinerary-share:${TRIP2_SHARE}`, JSON.stringify({ ownerEmail: OWNER, kind: "client" })]);
  await lb.raw(["SET", `white-glove:traveler-share:${DINA_DOOR}`, JSON.stringify({ ownerEmail: OWNER, tripId: "trip1", travelerId: "t1", invitedEmail: DINA })]);
}
function req(url: string, init: { body?: unknown; ip?: string; origin?: string } = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": init.ip ?? `10.1.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` };
  if (init.body !== undefined) headers["content-type"] = "application/json";
  if (init.origin) headers.origin = init.origin;
  return new NextRequest(new URL(url, "https://whitegloveitineraries.com"), { method: "POST", headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
}
type Paths = { store: typeof store; core: typeof core };
async function both<T>(run: (m: typeof core) => Promise<T> | T): Promise<{ old: T; next: T }> {
  return { old: await run(store as unknown as typeof core), next: await run(core) };
}

describe("account core: old and new import paths", { skip: !available && "redis-server is not installed" }, () => {
  before(async () => {
    lb = await startLoopback();
    process.env.UPSTASH_REDIS_REST_URL = lb.url;
    process.env.UPSTASH_REDIS_REST_TOKEN = lb.token;
    process.env.WGI_IDENTITY_SECRET = "test-identity-secret-0123456789abcdef";
    process.env.WHITE_GLOVE_SESSION_SECRET = SECRET;
    process.env.WGI_TRAVELER_CODES = "1";
    await seed();
    store = await import("../lib/account-store");
    core = await import("../lib/account-core");
    L = await import("../lib/traveler-identity");
  });
  after(async () => { await lb?.stop(); });

  test("share the same functions, not copies", () => {
    for (const name of SHARED) {
      assert.equal(typeof core[name], "function", name);
      assert.ok(Object.is((store as Record<string, unknown>)[name], core[name]), `${name} must be the same function on both paths`);
    }
  });

  test("account sessions: valid, bad and other-account cookies answer the same", async () => {
    const valid = store.createSessionCookie(OWNER);
    assert.equal(core.createSessionCookie(OWNER), valid);
    const [encoded, sig] = [valid.slice(0, valid.lastIndexOf(".")), valid.slice(valid.lastIndexOf(".") + 1)];
    const forged = `${encodeURIComponent(DINA)}.${sig}`; // another account's email under this signature
    const otherSecret = `${encoded}.${createHmac("sha256", "not-the-secret").update(OWNER).digest("base64url")}`;
    const cases: [string, string | undefined, string | null][] = [
      ["valid", valid, OWNER],
      ["valid, other account", store.createSessionCookie(DINA), DINA],
      ["tampered signature", `${encoded}.${sig.slice(0, -2)}xx`, null],
      ["other account under this signature", forged, null],
      ["signed with another secret", otherSecret, null],
      ["no signature", encoded, null],
      ["empty", "", null],
      ["missing", undefined, null],
      ["garbage", "%%%.###", null],
    ];
    for (const [label, cookie, expected] of cases) {
      let r: { old: unknown; next: unknown };
      try {
        r = await both(async (m) => ({ email: m.readSessionEmail(cookie), data: await m.getCurrentAccountData(cookie), summary: await m.getCurrentAccountSummary(cookie) }));
      } catch (error) {
        // decodeURIComponent throws on a malformed cookie on both paths alike.
        assert.equal(label, "garbage", String(error));
        assert.throws(() => store.readSessionEmail(cookie)); assert.throws(() => core.readSessionEmail(cookie));
        continue;
      }
      assert.deepEqual(r.old, r.next, label);
      assert.equal((r.next as { email: string | null }).email, expected, label);
    }
    const mine = await core.getCurrentAccountData(valid);
    assert.equal(mine?.email, OWNER);
    assert.deepEqual(core.summarizeAccount(mine!.email, mine!.record, mine!.data), store.summarizeAccount(mine!.email, mine!.record, mine!.data));
  });

  test("an account session with no secret configured is refused on both paths", async () => {
    const valid = store.createSessionCookie(OWNER);
    const saved = { secret: process.env.WHITE_GLOVE_SESSION_SECRET, admin: process.env.ADMIN_PASSWORD, env: process.env.NODE_ENV };
    delete process.env.WHITE_GLOVE_SESSION_SECRET; delete process.env.ADMIN_PASSWORD;
    (process.env as Record<string, string>).NODE_ENV = "production";
    try {
      const r = await both((m) => m.readSessionEmail(valid));
      assert.deepEqual(r, { old: null, next: null });
    } finally {
      process.env.WHITE_GLOVE_SESSION_SECRET = saved.secret;
      if (saved.admin !== undefined) process.env.ADMIN_PASSWORD = saved.admin;
      (process.env as Record<string, string | undefined>).NODE_ENV = saved.env;
    }
  });

  test("password checks answer the same, and hashing still goes through deriveAccountPassword", async () => {
    const cases: [string, string, string][] = [
      [OWNER, PASSWORD, "ok"], [" ORG@Example.com ", PASSWORD, "ok"], [OWNER, "wrong-password-1", "credentials"],
      [NEWBIE, PASSWORD, "unverified"], ["nobody@example.com", PASSWORD, "missing"],
    ];
    for (const [email, password, expected] of cases) {
      const r = await both((m) => m.verifyAccountStatus(email, password));
      assert.deepEqual(r.old, r.next, email);
      assert.equal(r.next.ok ? "ok" : r.next.reason, expected, email);
    }
  });

  test("login route: same answers and a session the old path accepts", async () => {
    const { POST } = await import("../app/api/account/login/route");
    const good = await POST(req("/api/account/login", { body: { email: OWNER, password: PASSWORD } }));
    assert.equal(good.status, 200);
    assert.deepEqual(await good.json(), { ok: true, email: OWNER });
    const cookie = good.cookies.get(store.accountCookieName());
    assert.ok(cookie?.value);
    assert.equal(store.readSessionEmail(cookie.value), OWNER);
    assert.match(cookie.value ?? "", /^org%40example\.com\.sid_[0-9a-f]{32}\.[A-Za-z0-9_-]+$/, "login sets a cookie with a server-side session id");
    assert.equal(cookie.httpOnly, true); assert.equal(cookie.path, "/"); assert.equal(cookie.sameSite, "lax"); assert.equal(cookie.maxAge, 60 * 60 * 24 * 30);
    const wrong = await POST(req("/api/account/login", { body: { email: DINA, password: "wrong-password-1" } }));
    const missing = await POST(req("/api/account/login", { body: { email: "nobody@example.com", password: PASSWORD } }));
    assert.equal(wrong.status, 401); assert.equal(missing.status, 401);
    // No account enumeration: wrong password and unknown account read the same.
    assert.deepEqual(await wrong.json(), await missing.json());
    assert.equal(wrong.headers.get("set-cookie"), null);
    const unverified = await POST(req("/api/account/login", { body: { email: NEWBIE, password: PASSWORD } }));
    assert.equal(unverified.status, 401);
    assert.equal((await unverified.json()).verificationRequired, true);
    assert.equal((await POST(req("/api/account/login", { body: { email: OWNER } }))).status, 400);
  });

  test("login lockout: ten tries per email, then 429 with Retry-After, even for the right password", async () => {
    const { POST } = await import("../app/api/account/login/route");
    const email = "lockout@example.com";
    await lb.raw(["SET", `white-glove:account:${email}`, JSON.stringify(account(email))]);
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await POST(req("/x", { body: { email, password: "wrong-password-1" } }))).status);
    assert.deepEqual(statuses, [401, 401, 401, 401, 401, 401, 401, 401, 401, 401, 429, 429]);
    const locked = await POST(req("/x", { body: { email, password: PASSWORD } }));
    assert.equal(locked.status, 429);
    const retry = Number(locked.headers.get("retry-after"));
    assert.ok(retry >= 1 && retry <= 15 * 60, String(retry));
    assert.equal(locked.headers.get("set-cookie"), null);
    assert.equal(Number(await lb.raw(["GET", `white-glove:rl:login:${email}`])), 10);
  });

  test("login lockout: ten tries per address across emails", async () => {
    const { POST } = await import("../app/api/account/login/route");
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await POST(req("/x", { ip: "203.0.113.77", body: { email: `spray${i}@example.com`, password: "wrong-password-1" } }))).status);
    assert.deepEqual(statuses, [401, 401, 401, 401, 401, 401, 401, 401, 401, 401, 429]);
  });

  test("logout clears the very cookie the session uses", async () => {
    const { POST } = await import("../app/api/account/logout/route");
    const res = await POST(new Request("https://whitegloveitineraries.com/api/account/logout", { method: "POST" }));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    const cleared = res.cookies.get(store.accountCookieName());
    assert.equal(core.accountCookieName(), store.accountCookieName());
    assert.equal(cleared?.value, ""); assert.equal(cleared?.maxAge, 0); assert.equal(cleared?.path, "/"); assert.equal(cleared?.httpOnly, true);
    assert.equal(core.readSessionEmail(cleared?.value), null);
  });

  test("trip reads answer the same on both paths", async () => {
    const runs: Array<(m: typeof core) => Promise<unknown>> = [
      (m) => m.getAccountData(OWNER), (m) => m.getAccountData("nobody@example.com"),
      (m) => m.getTripForIdentity(OWNER, "trip1"), (m) => m.getTripForIdentity(OWNER, "nope"),
      (m) => m.resolveTripShare(TRIP_SHARE), (m) => m.resolveTripShare(DINA_DOOR),
      (m) => m.resolveTripShare("NOSUCHSHARE123"), (m) => m.resolveTripShare("../bad"),
      (m) => m.getShareOwnerEmail(TRIP2_SHARE), (m) => m.getAccountRecord(NEWBIE),
    ];
    for (const run of runs) {
      const r = await both(run);
      assert.deepEqual(r.old, r.next);
    }
    assert.deepEqual(await core.resolveTripShare(DINA_DOOR), { ownerEmail: OWNER, tripId: "trip1", travelerId: "t1" });
  });

  test("code claim lockout: ten codes per address, then 429", async () => {
    const { POST } = await import("../app/api/trip-identity/claim/route");
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await POST(req("/api/trip-identity/claim", { ip: "198.51.100.9", body: { code: "ZZZZ-ZZZZ-ZZ", shareId: TRIP_SHARE } }))).status);
    assert.deepEqual(statuses, [404, 404, 404, 404, 404, 404, 404, 404, 404, 404, 429]);
    assert.equal((await POST(req("/x", { origin: "https://evil.example", body: { code: "ZZZZ-ZZZZ-ZZ" } }))).status, 403);
  });

  test("trip sessions: valid, other-traveler, forged and expired", async () => {
    const moshe = await L.issuePersonalCode(OWNER, "trip1", "t2");
    assert.ok(moshe);
    const { POST } = await import("../app/api/trip-identity/claim/route");
    const claimed = await POST(req("/api/trip-identity/claim", { body: { code: moshe.code, shareId: TRIP_SHARE } }));
    assert.equal(claimed.status, 200);
    const set = claimed.cookies.getAll().find((c) => c.name.startsWith("white_glove_tm_"));
    assert.ok(set?.value);
    const door = ((await claimed.json()) as { openPath: string }).openPath.split("/")[2];
    const jar = new Map([[set.name, set.value]]);
    const cookies = { get: (n: string) => jar.has(n) ? { value: jar.get(n)! } : undefined, getAll: () => [...jar].map(([name, value]) => ({ name, value })) };
    assert.equal((await L.webTravelerForDoor(cookies, door))?.travelerId, "t2");
    // Moshe's browser session is not Dina's: another traveler's door refuses it.
    assert.equal(await L.webTravelerForDoor(cookies, DINA_DOOR), null);
    jar.set(set.name, set.value.slice(0, -2) + "xx");
    assert.equal(await L.webTravelerForDoor(cookies, door), null);
    const t = await L.redeemForNative(TRIP_SHARE, moshe.code);
    assert.ok(t.ok);
    const h = (token: string) => ({ headers: { get: (n: string) => n.toLowerCase() === "authorization" ? `Bearer ${token}` : null } });
    if (!t.ok) return;
    assert.equal((await L.getNativeTraveler(h(t.value.accessToken), TRIP_SHARE)).ok, true);
    const otherTrip = await L.getNativeTraveler(h(t.value.accessToken), TRIP2_SHARE);
    assert.equal(otherTrip.ok, false); if (!otherTrip.ok) assert.equal(otherTrip.status, 403);
    const otherDoor = await L.getNativeTraveler(h(t.value.accessToken), DINA_DOOR);
    assert.equal(otherDoor.ok, false); if (!otherDoor.ok) assert.equal(otherDoor.status, 403);
    const realNow = Date.now; Date.now = () => realNow() + 16 * 60_000;
    try {
      const expired = await L.getNativeTraveler(h(t.value.accessToken), TRIP_SHARE);
      assert.equal(expired.ok, false); if (!expired.ok) { assert.equal(expired.status, 401); assert.equal(expired.error, "token-expired"); }
    } finally { Date.now = realNow; }
  });

  test("password sign-in through the identity layer still lists private invites (lazy store load)", async () => {
    await lb.raw(["SET", `white-glove:traveler-invites:${DINA}`, JSON.stringify([DINA_DOOR])]);
    const r = await L.loginForNative(DINA, PASSWORD, null);
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.value.participant.travelerId, "t1");
    const bad = await L.loginForNative(DINA, "wrong-password-1", null);
    assert.equal(bad.ok, false); if (!bad.ok) assert.equal(bad.status, 401);
  });
});
