import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { pbkdf2Sync } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { NextRequest } from "next/server";
import { redisServerAvailable, startLoopback, type Loopback } from "./helpers/upstash-loopback";
import { totpAt } from "../lib/totp";

const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolveOriginal = loader._resolveFilename;
loader._resolveFilename = function (request: string, ...rest: unknown[]) {
  return request === "server-only" ? path.join(__dirname, "helpers", "empty-module.cjs") : resolveOriginal.call(this, request, ...rest);
};

const available = redisServerAvailable();
const OWNER = "org@example.com";
const DINA = "dina@example.com";
const TRIP_SHARE = "TRIPSHAREaaaa1111";
const PASSWORD = "Correct-horse-9";
let lb: Loopback;

function account(email: string) {
  const salt = "a".repeat(32);
  return { email, identityKind: "email", name: email.split("@")[0], salt, passwordHash: pbkdf2Sync(PASSWORD, salt, 120_000, 64, "sha256").toString("hex"), createdAt: "2026-11-01T00:00:00.000Z", verifiedAt: "2026-11-01T00:00:00.000Z" };
}

async function seed() {
  const now = "2026-12-01T00:00:00.000Z";
  const itinerary = {
    title: "Rome", startDate: "2027-01-10", endDate: "2027-01-14", days: [],
    travelers: [{ id: "t1", name: "Dina Cohen", email: DINA, hasOwnAccess: true }, { id: "t2", name: "Moshe Cohen" }],
    flights: [], lodging: [], activities: [],
  };
  const trips = [{ id: "trip1", name: "Rome", shareId: TRIP_SHARE, route: [], createdAt: now, updatedAt: now, itinerary }];
  for (const e of [OWNER, DINA]) await lb.raw(["SET", "white-glove:account:" + e, JSON.stringify(account(e))]);
  await lb.raw(["SET", "white-glove:account-data:" + OWNER, JSON.stringify({ route: [], favorites: [], trips, activeTripId: "trip1", updatedAt: now })]);
  await lb.raw(["SET", "white-glove:itinerary-share:" + TRIP_SHARE, JSON.stringify({ ownerEmail: OWNER, kind: "client" })]);
}

function req(url: string, init: { body?: unknown; bearer?: string; method?: string } = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": "10.3.0." + Math.floor(Math.random() * 250) };
  const body = init.body === undefined ? undefined : JSON.stringify(init.body);
  if (body !== undefined) headers["content-type"] = "application/json";
  if (init.bearer) headers.authorization = "Bearer " + init.bearer;
  return new NextRequest(new URL(url, "https://whitegloveitineraries.com"), { method: init.method ?? (body === undefined ? "GET" : "POST"), headers, body });
}

describe("app 2.1.21 server routes", { skip: !available && "redis-server is not installed" }, () => {
  let ownerToken = "";
  let guestToken = "";
  let ai: typeof import("../app/api/trip-group/ai-link/route");
  let sharing: typeof import("../app/api/trip-group/sharing/route");
  let saved: typeof import("../app/api/native/v1/saved-bookings/route");
  let ack: typeof import("../app/api/native/v1/saved-bookings/ack/route");
  let save: typeof import("../app/api/save-booking/route");
  let twofa: typeof import("../app/api/native/v1/auth/2fa/route");
  let feed: typeof import("../app/api/ai/trip/route");

  before(async () => {
    lb = await startLoopback();
    process.env.UPSTASH_REDIS_REST_URL = lb.url;
    process.env.UPSTASH_REDIS_REST_TOKEN = lb.token;
    process.env.WGI_IDENTITY_SECRET = "test-identity-secret-0123456789abcdef";
    process.env.WHITE_GLOVE_SESSION_SECRET = "test-session-secret-0123456789abcdef";
    process.env.WGI_TRAVELER_CODES = "1";
    await seed();
    const I = await import("../lib/traveler-identity");
    const owner = await I.loginForNative(OWNER, PASSWORD, TRIP_SHARE);
    const guest = await I.loginForNative(DINA, PASSWORD, TRIP_SHARE);
    assert.equal(owner.ok, true, JSON.stringify(owner));
    assert.equal(guest.ok, true, JSON.stringify(guest));
    ownerToken = owner.ok ? owner.value.accessToken : "";
    guestToken = guest.ok ? guest.value.accessToken : "";
    ai = await import("../app/api/trip-group/ai-link/route");
    sharing = await import("../app/api/trip-group/sharing/route");
    saved = await import("../app/api/native/v1/saved-bookings/route");
    ack = await import("../app/api/native/v1/saved-bookings/ack/route");
    save = await import("../app/api/save-booking/route");
    twofa = await import("../app/api/native/v1/auth/2fa/route");
    feed = await import("../app/api/ai/trip/route");
  });
  after(async () => { await lb?.stop(); });

  test("AI link: owner creates, reads, and revokes; guest cannot; feed has no @", async () => {
    const empty = await ai.GET(req("/api/trip-group/ai-link?code=" + TRIP_SHARE, { bearer: ownerToken }));
    assert.equal(empty.status, 200);
    assert.deepEqual(await empty.json(), { link: null });
    const denied = await ai.POST(req("/api/trip-group/ai-link", { bearer: guestToken, body: { code: TRIP_SHARE, action: "create" } }));
    assert.equal(denied.status, 403);
    const created = await ai.POST(req("/api/trip-group/ai-link", { bearer: ownerToken, body: { code: TRIP_SHARE, action: "create" } }));
    assert.equal(created.status, 201);
    const body = await created.json() as { url: string };
    assert.match(body.url, /\/api\/ai\/trip\?token=/);
    const listed = await ai.GET(req("/api/trip-group/ai-link?code=" + TRIP_SHARE, { bearer: ownerToken }));
    assert.equal((await listed.json() as { url: string }).url, body.url);
    const token = new URL(body.url).searchParams.get("token") || "";
    const read = await feed.GET(new Request("https://whitegloveitineraries.com/api/ai/trip?token=" + token));
    assert.equal(read.status, 200);
    assert.equal((await read.text()).includes("@"), false);
    const revoked = await ai.POST(req("/api/trip-group/ai-link", { bearer: ownerToken, body: { code: TRIP_SHARE, action: "revoke" } }));
    assert.equal(revoked.status, 200);
    const after = await feed.GET(new Request("https://whitegloveitineraries.com/api/ai/trip?token=" + token));
    assert.equal(after.status, 404);
  });

  test("saved bookings: save-booking stores one, GET lists it, ack removes it", async () => {
    const posted = await save.POST(req("/api/save-booking", { body: { code: "https://www.whitegloveitineraries.com/i/" + TRIP_SHARE + "/app", title: "Hotel Roma", url: "https://example.com/booking", source: "save-booking" } }));
    assert.equal(posted.status, 201);
    const list = await saved.GET(req("/api/native/v1/saved-bookings?code=" + TRIP_SHARE, { bearer: ownerToken }));
    assert.equal(list.status, 200);
    const body = await list.json() as { bookings: { id: string; title: string }[] };
    assert.equal(body.bookings[0]?.title, "Hotel Roma");
    const acked = await ack.POST(req("/api/native/v1/saved-bookings/ack", { bearer: ownerToken, body: { code: TRIP_SHARE, id: body.bookings[0].id } }));
    assert.equal(acked.status, 200);
    assert.deepEqual(await acked.json(), { ok: true });
    const again = await saved.GET(req("/api/native/v1/saved-bookings?code=" + TRIP_SHARE, { bearer: ownerToken }));
    assert.deepEqual((await again.json() as { bookings: unknown[] }).bookings, []);
  });

  test("sharing: guests have no emails; only the owner can POST", async () => {
    const list = await sharing.GET(req("/api/trip-group/sharing?code=" + TRIP_SHARE, { bearer: ownerToken }));
    assert.equal(list.status, 200);
    const body = await list.json() as { guests: { id: string; name: string; role: string; hideWallet: boolean }[] };
    assert.equal(JSON.stringify(body).includes("@"), false);
    assert.ok(body.guests.length >= 1);
    const denied = await sharing.POST(req("/api/trip-group/sharing", { bearer: guestToken, body: { code: TRIP_SHARE, guests: [{ id: body.guests[0].id, role: "edit", hideWallet: true }] } }));
    assert.equal(denied.status, 403);
    const savedShare = await sharing.POST(req("/api/trip-group/sharing", { bearer: ownerToken, body: { code: TRIP_SHARE, guests: [{ id: body.guests[0].id, role: "edit", hideWallet: true }] } }));
    assert.equal(savedShare.status, 200);
    const after = await sharing.GET(req("/api/trip-group/sharing?code=" + TRIP_SHARE, { bearer: ownerToken }));
    const updated = await after.json() as { guests: { id: string; role: string; hideWallet: boolean }[] };
    const guest = updated.guests.find((g) => g.id === body.guests[0].id);
    assert.equal(guest?.role, "edit");
    assert.equal(guest?.hideWallet, true);
  });

  test("2FA: begin, verify, enabled, disable", async () => {
    const before = await twofa.GET(req("/api/native/v1/auth/2fa", { bearer: ownerToken }));
    assert.equal(before.status, 200);
    assert.deepEqual(await before.json(), { enabled: false });
    const begin = await twofa.POST(req("/api/native/v1/auth/2fa", { bearer: ownerToken, body: { action: "begin" } }));
    assert.equal(begin.status, 200);
    const started = await begin.json() as { secret: string; otpauthUri: string };
    assert.ok(started.secret);
    assert.match(started.otpauthUri, /^otpauth:\/\/totp\//);
    const verify = await twofa.POST(req("/api/native/v1/auth/2fa", { bearer: ownerToken, body: { action: "verify", code: totpAt(started.secret) } }));
    assert.equal(verify.status, 200);
    assert.deepEqual(await verify.json(), { ok: true });
    const on = await twofa.GET(req("/api/native/v1/auth/2fa", { bearer: ownerToken }));
    assert.deepEqual(await on.json(), { enabled: true });
    const off = await twofa.POST(req("/api/native/v1/auth/2fa", { bearer: ownerToken, body: { action: "disable", code: totpAt(started.secret) } }));
    assert.equal(off.status, 200);
    const end = await twofa.GET(req("/api/native/v1/auth/2fa", { bearer: ownerToken }));
    assert.deepEqual(await end.json(), { enabled: false });
    const anon = await twofa.GET(req("/api/native/v1/auth/2fa"));
    assert.equal(anon.status, 401);
  });
});
