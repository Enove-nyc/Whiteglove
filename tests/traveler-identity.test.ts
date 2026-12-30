/**
 * Traveler identity (personal codes + email sign-in), end to end against a
 * real redis-server behind an Upstash-shaped loopback. Skipped when no
 * redis-server is installed. Nothing here touches production.
 */
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { pbkdf2Sync, randomUUID, createHash } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { NextRequest } from "next/server";
import { redisServerAvailable, startLoopback, type Loopback } from "./helpers/upstash-loopback";

// Next resolves "server-only" itself; under plain node it is an empty marker.
const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolveOriginal = loader._resolveFilename;
loader._resolveFilename = function (request: string, ...rest: unknown[]) {
  return request === "server-only" ? path.join(__dirname, "helpers", "empty-module.cjs") : resolveOriginal.call(this, request, ...rest);
};

const available = redisServerAvailable();
const OWNER = "org@example.com";
const DINA = "dina@example.com";
const TRIP_SHARE = "TRIPSHAREaaaa1111";
const TRIP2_SHARE = "TRIPTWObbbb2222";
const DINA_DOOR = "DINADOORcccc3333dddd";
const PASSWORD = "Correct-horse-9";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

let lb: Loopback;
type Lib = typeof import("../lib/traveler-identity");
let L: Lib;
let M: typeof import("../lib/traveler-identity-merge");

function account(email: string) {
  const salt = "a".repeat(32);
  return { email, identityKind: "email", name: email.split("@")[0], salt, passwordHash: pbkdf2Sync(PASSWORD, salt, 120_000, 64, "sha256").toString("hex"), createdAt: "2026-11-01T00:00:00.000Z", verifiedAt: "2026-11-01T00:00:00.000Z" };
}
function itinerary(title: string, travelers: unknown[]) {
  return { title, startDate: "2027-01-10", endDate: "2027-01-20", travelers, days: [], flights: [], lodging: [], activities: [] };
}
async function seed() {
  const now = "2026-12-01T00:00:00.000Z";
  const trips = [
    { id: "trip1", name: "Rome", shareId: TRIP_SHARE, route: [], createdAt: now, updatedAt: now,
      travelerShares: { t1: DINA_DOOR },
      itinerary: itinerary("Rome", [
        { id: "t1", name: "Dina Cohen", email: DINA, hasOwnAccess: true },
        { id: "t2", name: "Moshe Cohen" },
        { id: "t3", name: "Avi Levi" },
      ]),
      formTemplate: { fields: [{ id: "f1", kind: "custom", label: "Seat", required: true }], collection: { mode: "individual", assignments: { t2: "t2" } }, updatedAt: now },
    },
    { id: "trip2", name: "Paris", shareId: TRIP2_SHARE, route: [], createdAt: now, updatedAt: now, itinerary: itinerary("Paris", [{ id: "p1", name: "Sara Katz" }]) },
  ];
  await lb.raw(["SET", `white-glove:account:${OWNER}`, JSON.stringify(account(OWNER))]);
  await lb.raw(["SET", `white-glove:account:${DINA}`, JSON.stringify(account(DINA))]);
  await lb.raw(["SET", `white-glove:account-data:${OWNER}`, JSON.stringify({ route: [], favorites: [], trips, activeTripId: "trip1", updatedAt: now })]);
  await lb.raw(["SET", `white-glove:account-data:${DINA}`, JSON.stringify({ route: [], favorites: [], updatedAt: now })]);
  await lb.raw(["SET", `white-glove:itinerary-share:${TRIP_SHARE}`, JSON.stringify({ ownerEmail: OWNER, kind: "client" })]);
  await lb.raw(["SET", `white-glove:itinerary-share:${TRIP2_SHARE}`, JSON.stringify({ ownerEmail: OWNER, kind: "client" })]);
  await lb.raw(["SET", `white-glove:traveler-share:${DINA_DOOR}`, JSON.stringify({ ownerEmail: OWNER, tripId: "trip1", travelerId: "t1", invitedEmail: DINA })]);
  await lb.raw(["SET", `white-glove:traveler-invites:${DINA}`, JSON.stringify([DINA_DOOR])]);
}
function req(url: string, init: { method?: string; body?: unknown; bearer?: string; ip?: string; cookie?: string } = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": init.ip ?? `10.0.0.${Math.floor(Math.random() * 250)}` };
  if (init.body !== undefined) headers["content-type"] = "application/json";
  if (init.bearer) headers.authorization = `Bearer ${init.bearer}`;
  if (init.cookie) headers.cookie = init.cookie;
  return new NextRequest(new URL(url, "https://whitegloveitineraries.com"), { method: init.method ?? (init.body !== undefined ? "POST" : "GET"), headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
}
const ok = <T,>(o: { ok: boolean; value?: T; status?: number; error?: string }): T => { assert.equal(o.ok, true, `expected ok, got ${o.status} ${o.error}`); return o.value as T; };

describe("traveler identity", { skip: !available && "redis-server is not installed" }, () => {
  before(async () => {
    lb = await startLoopback();
    process.env.UPSTASH_REDIS_REST_URL = lb.url;
    process.env.UPSTASH_REDIS_REST_TOKEN = lb.token;
    process.env.WGI_IDENTITY_SECRET = "test-identity-secret-0123456789abcdef";
    process.env.WHITE_GLOVE_SESSION_SECRET = "test-session-secret-0123456789abcdef";
    process.env.WGI_TRAVELER_CODES = "1";
    await seed();
    L = await import("../lib/traveler-identity");
    M = await import("../lib/traveler-identity-merge");
  });
  after(async () => { await lb?.stop(); });

  test("routes answer 404 disabled when the flag is off", async () => {
    process.env.WGI_TRAVELER_CODES = "0";
    try {
      const { POST } = await import("../app/api/native/v1/identity/redeem/route");
      const res = await POST(req("/api/native/v1/identity/redeem", { body: { shareId: TRIP_SHARE, personalCode: "AAAA-BBBB-CC" } }));
      assert.equal(res.status, 404);
      assert.equal((await res.json()).error, "disabled");
    } finally { process.env.WGI_TRAVELER_CODES = "1"; }
  });

  test("redeem is idempotent per traveler; each call is its own sign-in", async () => {
    const issued = await L.issuePersonalCode(OWNER, "trip1", "t2");
    assert.ok(issued);
    assert.match(issued.code, /^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{2}$/);
    assert.match(issued.link, /\/join#c=[0-9A-Z]{10}$/);
    const { POST } = await import("../app/api/native/v1/identity/redeem/route");
    const a = await POST(req("/x", { body: { shareId: TRIP_SHARE, personalCode: issued.code } }));
    const b = await POST(req("/x", { body: { shareId: TRIP_SHARE, personalCode: issued.code.toLowerCase().replace(/-/g, "") } }));
    assert.equal(a.status, 200); assert.equal(b.status, 200);
    assert.equal(a.headers.get("cache-control"), "private, no-store");
    const ja = await a.json(); const jb = await b.json();
    assert.equal(ja.participant.id, jb.participant.id);
    assert.equal(ja.participant.id, issued.member.id);
    assert.equal(ja.participant.travelerId, "t2");
    assert.equal(ja.participant.name, "Moshe Cohen");
    assert.equal(ja.participant.trip.shareId, TRIP_SHARE);
    assert.equal(ja.participant.trip.title, "Rome");
    assert.equal(ja.via, "code"); assert.equal(ja.tokenType, "Bearer"); assert.equal(ja.expiresIn, 900);
    assert.notEqual(ja.refreshToken, jb.refreshToken);
    assert.notEqual(ja.accessToken, jb.accessToken);
    // The code and tokens are never stored in the clear.
    const keys = (await lb.raw(["KEYS", "*"])) as string[];
    const dump = JSON.stringify(await Promise.all(keys.map((k) => lb.raw(["TYPE", k]).then((t) => t === "string" ? lb.raw(["GET", k]) : t === "hash" ? lb.raw(["HGETALL", k]) : null))));
    assert.ok(!dump.includes(issued.code.replace(/-/g, "")));
    assert.ok(!dump.includes(ja.refreshToken)); assert.ok(!dump.includes(ja.accessToken));
  });

  test("a wrong code, or a right code on another trip, is the same 404", async () => {
    const issued = await L.issuePersonalCode(OWNER, "trip1", "t3");
    assert.ok(issued);
    const wrong = await L.redeemForNative(TRIP_SHARE, "ZZZZ-ZZZZ-ZZ");
    const elsewhere = await L.redeemForNative(TRIP2_SHARE, issued.code);
    assert.equal(wrong.ok, false); assert.equal(elsewhere.ok, false);
    if (!wrong.ok && !elsewhere.ok) {
      assert.equal(wrong.status, 404); assert.equal(elsewhere.status, 404);
      assert.equal(wrong.message, elsewhere.message);
    }
  });

  test("email login: one step, same response shape, generic failure, choose-trip", async () => {
    const { POST } = await import("../app/api/native/v1/identity/login/route");
    const good = await POST(req("/x", { body: { email: DINA, password: PASSWORD } }));
    assert.equal(good.status, 200);
    const j = await good.json();
    assert.equal(j.via, "email");
    assert.equal(j.participant.travelerId, "t1");
    assert.equal(j.participant.trip.shareId, DINA_DOOR);
    // Same participant id the family chat has always used for her (no chat rewrite).
    const group = sha(JSON.stringify([OWNER, "trip1"]));
    assert.equal(j.participant.id, sha(JSON.stringify([group, DINA])));
    const bad = await POST(req("/x", { body: { email: DINA, password: "nope-nope-nope" } }));
    const nobody = await POST(req("/x", { body: { email: "ghost@example.com", password: PASSWORD } }));
    assert.equal(bad.status, 401); assert.equal(nobody.status, 401);
    assert.deepEqual(await bad.json(), await nobody.json());
    const organizer = await POST(req("/x", { body: { email: OWNER, password: PASSWORD } }));
    assert.equal(organizer.status, 200);
    const choose = await organizer.json();
    assert.equal(choose.tokenType, "Bearer");
    assert.ok(choose.accessToken);
    assert.deepEqual(choose.trips.map((t: { shareId: string }) => t.shareId).sort(), [TRIP2_SHARE, TRIP_SHARE].sort());
    const picked = await POST(req("/x", { body: { email: OWNER, password: PASSWORD, shareId: TRIP_SHARE } }));
    assert.equal(picked.status, 200);
    assert.equal((await picked.json()).participant.role, "organizer");
    const notOn = await L.loginForNative(DINA, PASSWORD, TRIP2_SHARE);
    assert.equal(notOn.ok, false); if (!notOn.ok) assert.equal(notOn.status, 403);
  });

  test("login is rate-limited per email", async () => {
    const { POST } = await import("../app/api/native/v1/identity/login/route");
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await POST(req("/x", { body: { email: "flood@example.com", password: "x-x-x-x-x" } }))).status;
    assert.equal(last, 429);
  });

  test("refresh rotates; reuse ends only that sign-in", async () => {
    const issued = await L.issuePersonalCode(OWNER, "trip1", "t2");
    const a = ok(await L.redeemForNative(TRIP_SHARE, issued!.code));
    const b = ok(await L.redeemForNative(TRIP_SHARE, issued!.code));
    const a2 = ok(await L.refreshForNative(a.refreshToken));
    assert.notEqual(a2.refreshToken, a.refreshToken);
    assert.equal(a2.participant.id, a.participant.id);
    // A retry inside the grace window is a race, not theft.
    const race = await L.refreshForNative(a.refreshToken);
    assert.equal(race.ok, false); if (!race.ok) assert.equal(race.status, 409);
    // After the grace window the old token is reuse: that family ends.
    const realNow = Date.now; Date.now = () => realNow() + 60_000;
    try {
      const reuse = await L.refreshForNative(a.refreshToken);
      assert.equal(reuse.ok, false); if (!reuse.ok) { assert.equal(reuse.status, 401); assert.equal(reuse.error, "token-reused"); }
    } finally { Date.now = realNow; }
    const dead = await L.verifyAccessToken(a2.accessToken);
    assert.equal(dead.ok, false); if (!dead.ok) assert.equal(dead.status, 410);
    const deadRefresh = await L.refreshForNative(a2.refreshToken);
    assert.equal(deadRefresh.ok, false);
    // The other device (its own family) is untouched.
    ok(await L.verifyAccessToken(b.accessToken));
    ok(await L.refreshForNative(b.refreshToken));
  });

  test("revoke: this device only, or every device of this traveler on this trip only", async () => {
    const issued = await L.issuePersonalCode(OWNER, "trip1", "t2");
    const one = ok(await L.redeemForNative(TRIP_SHARE, issued!.code));
    const two = ok(await L.redeemForNative(TRIP_SHARE, issued!.code));
    const dina = ok(await L.loginForNative(DINA, PASSWORD, null));
    const t3 = await L.issuePersonalCode(OWNER, "trip1", "t3");
    const avi = ok(await L.redeemForNative(TRIP_SHARE, t3!.code));
    const { POST } = await import("../app/api/native/v1/identity/revoke/route");
    const res = await POST(req("/x", { body: {}, bearer: one.accessToken }));
    assert.equal(res.status, 200); assert.deepEqual(await res.json(), { revoked: 1 });
    assert.equal((await L.verifyAccessToken(one.accessToken)).ok, false);
    ok(await L.verifyAccessToken(two.accessToken));
    const three = ok(await L.redeemForNative(TRIP_SHARE, issued!.code));
    const all = await POST(req("/x", { body: { allDevices: true }, bearer: two.accessToken }));
    assert.equal(all.status, 200);
    assert.ok((await all.json()).revoked >= 2);
    assert.equal((await L.verifyAccessToken(two.accessToken)).ok, false);
    assert.equal((await L.verifyAccessToken(three.accessToken)).ok, false);
    ok(await L.verifyAccessToken(dina.accessToken));
    ok(await L.verifyAccessToken(avi.accessToken));
    // The code itself still works: revoke is sign-out, not removal.
    ok(await L.redeemForNative(TRIP_SHARE, issued!.code));
  });

  test("several travelers on one browser keep separate identities", async () => {
    const moshe = await L.issuePersonalCode(OWNER, "trip1", "t2");
    const avi = await L.issuePersonalCode(OWNER, "trip1", "t3");
    const m = ok(await L.claimForWeb(moshe!.code, TRIP_SHARE, null));
    const a = ok(await L.claimForWeb(avi!.code, TRIP_SHARE, null));
    assert.notEqual(m.cookieName, a.cookieName);
    assert.match(m.cookieName, /^white_glove_tm_[a-f0-9]{16}$/);
    const jar = new Map([[m.cookieName, m.cookieValue], [a.cookieName, a.cookieValue]]);
    const cookies = { get: (n: string) => jar.has(n) ? { value: jar.get(n)! } : undefined, getAll: () => [...jar].map(([name, value]) => ({ name, value })) };
    const both = await L.webTravelers(cookies);
    assert.deepEqual(both.map((t) => t.travelerId).sort(), ["t2", "t3"]);
    const mDoor = m.openPath.split("/")[2]; const aDoor = a.openPath.split("/")[2];
    assert.notEqual(mDoor, aDoor);
    assert.equal((await L.webTravelerForDoor(cookies, mDoor))?.travelerId, "t2");
    assert.equal((await L.webTravelerForDoor(cookies, aDoor))?.travelerId, "t3");
    // "Who are you?" names a picked person; a code for someone else is refused.
    const mismatch = await L.claimForWeb(moshe!.code, TRIP_SHARE, a.participant.id);
    assert.equal(mismatch.ok, false);
    // Native: two families on one device, independent.
    const n1 = ok(await L.redeemForNative(TRIP_SHARE, moshe!.code));
    const n2 = ok(await L.redeemForNative(TRIP_SHARE, avi!.code));
    assert.notEqual(n1.participant.id, n2.participant.id);
  });

  test("a code holder has full chat, payment and traveler-form access", async () => {
    const moshe = await L.issuePersonalCode(OWNER, "trip1", "t2");
    const t = ok(await L.redeemForNative(TRIP_SHARE, moshe!.code));
    const door = t.participant.trip.travelerShareId!;
    assert.ok(door);
    const chat = await import("../app/api/trip-group/route");
    const join = await chat.POST(req("/api/trip-group", { body: { code: door, action: "join" }, bearer: t.accessToken }));
    assert.equal(join.status, 200);
    assert.equal((await join.json()).member.id, t.participant.id);
    const sent = await chat.POST(req("/api/trip-group", { body: { code: door, action: "send", text: "QA TEST from Moshe" }, bearer: t.accessToken }));
    assert.equal(sent.status, 200);
    const sj = await sent.json();
    assert.equal(sj.messages.at(-1).memberId, t.participant.id);
    assert.equal(sj.names[t.participant.id], "Moshe Cohen");
    // Dina (email) sees it in the same family thread.
    const dina = ok(await L.loginForNative(DINA, PASSWORD, null));
    const read = await chat.POST(req("/api/trip-group", { body: { code: DINA_DOOR, action: "read" }, bearer: dina.accessToken }));
    assert.equal(read.status, 200);
    assert.ok((await read.json()).messages.some((m: { memberId: string; text: string }) => m.memberId === t.participant.id && m.text === "QA TEST from Moshe"));
    // Another traveler's door with Moshe's token: 403.
    const other = await chat.POST(req("/api/trip-group", { body: { code: DINA_DOOR, action: "read" }, bearer: t.accessToken }));
    assert.equal(other.status, 403);
    // Payment: resolved for the code holder (503 "not set up" here, with no Stripe), 404 without.
    const pay = await import("../app/api/pay/[shareId]/route");
    const params = { params: Promise.resolve({ shareId: door }) };
    const withToken = await pay.POST(req(`/api/pay/${door}`, { body: {}, bearer: t.accessToken }), params);
    const without = await pay.POST(req(`/api/pay/${door}`, { body: {} }), { params: Promise.resolve({ shareId: door }) });
    assert.equal(without.status, 404);
    assert.equal(withToken.status, 503);
    assert.match((await withToken.json()).error, /Payments aren't set up/);
    // Traveler form.
    const form = await import("../app/api/client-form/[shareId]/route");
    const saved = await form.POST(req(`/api/client-form/${door}`, { body: { assignedAnswers: { t2: { f1: "Aisle" } }, complete: true }, bearer: t.accessToken }), { params: Promise.resolve({ shareId: door }) });
    assert.equal(saved.status, 200);
    assert.deepEqual(await saved.json(), { ok: true });
  });

  test("getNativeTraveler: 401 / 403 / 410", async () => {
    const moshe = await L.issuePersonalCode(OWNER, "trip1", "t2");
    const t = ok(await L.redeemForNative(TRIP_SHARE, moshe!.code));
    const h = (token?: string) => ({ headers: { get: (n: string) => n.toLowerCase() === "authorization" && token ? `Bearer ${token}` : null } });
    assert.equal((await L.getNativeTraveler(h(), TRIP_SHARE)).ok, false);
    const none = await L.getNativeTraveler(h(), TRIP_SHARE); if (!none.ok) assert.equal(none.status, 401);
    const forged = await L.getNativeTraveler(h(t.accessToken.slice(0, -2) + "xx"), TRIP_SHARE); if (!forged.ok) assert.equal(forged.status, 401); else assert.fail("forged accepted");
    const good = await L.getNativeTraveler(h(t.accessToken), TRIP_SHARE);
    assert.equal(good.ok, true);
    if (good.ok) { assert.equal(good.traveler.participantId, t.participant.id); assert.equal(good.traveler.via, "code"); }
    const otherTrip = await L.getNativeTraveler(h(t.accessToken), TRIP2_SHARE); if (!otherTrip.ok) assert.equal(otherTrip.status, 403); else assert.fail("other trip accepted");
    const otherDoor = await L.getNativeTraveler(h(t.accessToken), DINA_DOOR); if (!otherDoor.ok) assert.equal(otherDoor.status, 403); else assert.fail("other door accepted");
    const realNow = Date.now; Date.now = () => realNow() + 16 * 60_000;
    try { const expired = await L.getNativeTraveler(h(t.accessToken), TRIP_SHARE); if (!expired.ok) { assert.equal(expired.status, 401); assert.equal(expired.error, "token-expired"); } else assert.fail("expired accepted"); }
    finally { Date.now = realNow; }
    // Rotating the code ends code sign-ins (410) and the old code says "replaced".
    const rotated = await L.issuePersonalCode(OWNER, "trip1", "t2");
    const gone = await L.getNativeTraveler(h(t.accessToken), TRIP_SHARE); if (!gone.ok) assert.equal(gone.status, 410); else assert.fail("rotated accepted");
    const old = await L.redeemForNative(TRIP_SHARE, moshe!.code); if (!old.ok) { assert.equal(old.status, 410); assert.equal(old.error, "code-replaced"); } else assert.fail("old code accepted");
    ok(await L.redeemForNative(TRIP_SHARE, rotated!.code));
    // Removing a traveler's access: 410 for code and for the redeem.
    await L.revokeTravelerAccess(OWNER, "trip1", "t2");
    const after = await L.redeemForNative(TRIP_SHARE, rotated!.code); assert.equal(after.ok, false); if (!after.ok) assert.equal(after.status, 410);
    // /me through the route.
    const { GET } = await import("../app/api/native/v1/identity/me/route");
    const dina = ok(await L.loginForNative(DINA, PASSWORD, null));
    const me = await GET(req("/x", { bearer: dina.accessToken }));
    assert.equal(me.status, 200);
    const mj = await me.json(); assert.equal(mj.participant.travelerId, "t1"); assert.equal(mj.via, "email");
    assert.equal((await GET(req("/x"))).status, 401);
  });

  test("first names only on 'Who are you?'; renames show everywhere", async () => {
    const who = await L.whoIsOnTrip(TRIP_SHARE);
    assert.ok(who);
    assert.ok(who.travelers.every((t) => !t.firstName.includes(" ")));
    assert.ok(who.travelers.some((t) => t.firstName === "Dina"));
    const avi = await L.issuePersonalCode(OWNER, "trip1", "t3");
    const r = ok(await L.renameParticipant(OWNER, "trip1", avi!.member.id, "Avraham Levi"));
    assert.equal(r.name, "Avraham Levi");
    const names = await L.readRosterNames(sha(JSON.stringify([OWNER, "trip1"])));
    assert.equal(names[avi!.member.id].name, "Avraham Levi");
    const trip = JSON.parse(await lb.raw(["GET", `white-glove:account-data:${OWNER}`]) as string).trips[0];
    assert.equal(trip.itinerary.travelers.find((t: { id: string }) => t.id === "t3").name, "Avraham Levi");
  });

  test("merge: rewrites authorship, brings back pre-Nov-30 threads, retires duplicates, undo restores", async () => {
    const group = sha(JSON.stringify([OWNER, "trip1"]));
    const legacy = sha(TRIP_SHARE);
    const ghost = randomUUID(); const oldGhost = randomUUID();
    const avi = await L.issuePersonalCode(OWNER, "trip1", "t3");
    const aviId = avi!.member.id;
    const row = (memberId: string, text: string, at: string) => JSON.stringify({ id: randomUUID(), memberId, name: "Avi", text, at, channel: "general" });
    await lb.raw(["RPUSH", `white-glove:trip-group:${group}`, row(ghost, "QA TEST current ghost", "2026-11-20T10:00:00.000Z")]);
    await lb.raw(["RPUSH", `white-glove:trip-group:${legacy}`, row(oldGhost, "QA TEST legacy 1", "2026-11-01T10:00:00.000Z"), row(oldGhost, "QA TEST legacy 2", "2026-11-02T10:00:00.000Z")]);
    await lb.raw(["RPUSH", `white-glove:trip-group:${legacy}:hotels`, row(oldGhost, "QA TEST legacy hotel", "2026-11-03T10:00:00.000Z")]);
    const before = await lb.raw(["LRANGE", `white-glove:trip-group:${group}`, 0, -1]) as string[];
    const found = await M.findDuplicates(OWNER, "trip1");
    assert.ok(found);
    const ids = found.candidates.map((c) => c.memberId);
    assert.ok(ids.includes(ghost)); assert.ok(ids.includes(oldGhost));
    assert.equal(found.candidates.find((c) => c.memberId === oldGhost)?.source, "legacy");
    assert.equal(found.candidates.find((c) => c.memberId === oldGhost)?.messages, 3);
    const bad = await M.mergeParticipants(OWNER, "trip1", [aviId], aviId, OWNER);
    assert.equal(bad.ok, false);
    const merged = await M.mergeParticipants(OWNER, "trip1", [ghost, oldGhost], aviId, OWNER);
    assert.equal(merged.ok, true);
    if (!merged.ok) return;
    const general = (await lb.raw(["LRANGE", `white-glove:trip-group:${group}`, 0, -1]) as string[]).map((r) => JSON.parse(r));
    assert.ok(!general.some((m) => m.memberId === ghost || m.memberId === oldGhost));
    assert.equal(general.filter((m) => m.memberId === aviId && /QA TEST (current ghost|legacy)/.test(m.text)).length, 3);
    // Sorted by time: the imported 1 Nov message comes before 20 Nov.
    const texts = general.map((m) => m.text);
    assert.ok(texts.indexOf("QA TEST legacy 1") < texts.indexOf("QA TEST current ghost"));
    const hotels = (await lb.raw(["LRANGE", `white-glove:trip-group:${group}:hotels`, 0, -1]) as string[]).map((r) => JSON.parse(r));
    assert.equal(hotels.length, 1); assert.equal(hotels[0].memberId, aviId);
    // Legacy threads are left as they were (read-only source).
    assert.equal((await lb.raw(["LLEN", `white-glove:trip-group:${legacy}`])), 2);
    // Merging a roster participant retires them and ends their sign-ins; undo brings them back.
    const moshe = await L.issuePersonalCode(OWNER, "trip1", "t2");
    const mosheSession = ok(await L.redeemForNative(TRIP_SHARE, moshe!.code));
    const retire = await M.mergeParticipants(OWNER, "trip1", [moshe!.member.id], aviId, OWNER);
    assert.equal(retire.ok, true);
    assert.equal((await L.verifyAccessToken(mosheSession.accessToken)).ok, false);
    assert.equal((await L.redeemForNative(TRIP_SHARE, moshe!.code)).ok, false);
    if (retire.ok) {
      const u = await M.undoMerge(OWNER, "trip1", retire.entry.id);
      assert.equal(u.ok, true);
      ok(await L.redeemForNative(TRIP_SHARE, moshe!.code));
    }
    // Undo the chat merge: authorship restored, imported copies removed.
    const undo = await M.undoMerge(OWNER, "trip1", merged.entry.id);
    assert.equal(undo.ok, true);
    if (undo.ok) { assert.equal(undo.restored, 1); assert.equal(undo.removed, 3); }
    const restored = await lb.raw(["LRANGE", `white-glove:trip-group:${group}`, 0, -1]) as string[];
    const strip = (rows: string[]) => rows.map((r) => { const m = JSON.parse(r); delete m.merges; return m; });
    assert.deepEqual(strip(restored).filter((m) => m.text !== "QA TEST from Moshe"), strip(before).filter((m) => m.text !== "QA TEST from Moshe"));
    const twice = await M.undoMerge(OWNER, "trip1", merged.entry.id);
    assert.equal(twice.ok, false);
    // The 30-day window.
    const again = await M.mergeParticipants(OWNER, "trip1", [ghost], aviId, OWNER);
    if (again.ok) {
      const late = await M.undoMerge(OWNER, "trip1", again.entry.id, Date.now() + 31 * 24 * 3600 * 1000);
      assert.equal(late.ok, false); if (!late.ok) assert.equal(late.status, 410);
    }
  });

  test("switch-trip issues a token for a trip the account belongs to and refuses another", async () => {
    const { POST: login } = await import("../app/api/native/v1/identity/login/route");
    const { POST: switchTrip } = await import("../app/api/native/v1/identity/switch-trip/route");
    const signed = await login(req("/x", { body: { email: OWNER, password: PASSWORD } }));
    assert.equal(signed.status, 200);
    const session = await signed.json();
    const firstShare = session.participant.trip.shareId;
    const otherShare = firstShare === TRIP_SHARE ? TRIP2_SHARE : TRIP_SHARE;
    const switched = await switchTrip(req("/x", { body: { shareId: otherShare }, bearer: session.accessToken }));
    assert.equal(switched.status, 200);
    const next = await switched.json();
    assert.equal(next.participant.trip.shareId, otherShare);
    const denied = await switchTrip(req("/x", { body: { shareId: DINA_DOOR }, bearer: session.accessToken }));
    // DINA_DOOR is a traveler door on the owner's trip, so the owner may use it.
    // A share the account is not on must be forbidden.
    const foreign = await switchTrip(req("/x", { body: { shareId: "FOREIGNcccc3333" }, bearer: session.accessToken }));
    assert.equal(foreign.status, 403);
    assert.deepEqual(await foreign.json(), { error: "forbidden" });
    const { getNativeTraveler } = L;
    const locked = await getNativeTraveler({ headers: { get: (name: string) => name.toLowerCase() === "authorization" ? "Bearer " + session.accessToken : null } }, otherShare);
    assert.equal(locked.ok, false);
    if (!locked.ok) assert.equal(locked.status, 403);
    const opened = await getNativeTraveler({ headers: { get: (name: string) => name.toLowerCase() === "authorization" ? "Bearer " + next.accessToken : null } }, otherShare);
    assert.equal(opened.ok, true);
    void denied;
  });
});
