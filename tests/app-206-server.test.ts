/* eslint-disable @typescript-eslint/no-explicit-any -- the test reads loosely typed JSON replies */
/**
 * Companion app 2.0.6 (versionCode 113) server fixes, against a real redis-server behind the Upstash-shaped
 * loopback (skipped when redis-server is missing). FCM and Google's token endpoint are stubbed; nothing leaves the machine.
 *  1. endCall removes only the leaving member and is idempotent
 *  2. a repeated join is 200; a decline affects only the decliner; everyone-declined still ends the ring
 *  3. call pushes: vc113+ data-only with callerName; older builds keep their payload
 *  4. redeem with a personal code and no shareId
 *  5. one call-history entry per call, no push, hidden from clients that do not draw it
 */
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { generateKeyPairSync, pbkdf2Sync } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, describe, test } from "node:test";
import { NextRequest } from "next/server";
import { redisServerAvailable, startLoopback, type Loopback } from "./helpers/upstash-loopback";
import {
  ACTIVE_SECONDS, RING_SECONDS, declineCallWithChange, endCallWithChange, endDeclinedCall, everyoneDeclined, joinCallWithChange, readCall, readLastCall, startCall, viewFor, callHistoryEntry, type Cmd, type StoredCall,
} from "@/lib/trip-call-store";
import { CALLER_NAME_VERSION_CODE, callRingData, readRegistration, readsCallerName } from "@/lib/fcm-notify";
import { CALL_ENTRY_MIN_APP_VERSION, wantsCallEntries, withoutCallEntries } from "@/lib/trip-chat-call-entries";
import { resetFcmCache } from "@/lib/fcm";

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
const CFG = { LIVEKIT_API_KEY: "APIkey123", LIVEKIT_API_SECRET: "s3cret-for-tests-only", LIVEKIT_URL: "wss://wgi-test.livekit.cloud" };
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const SERVICE_ACCOUNT = JSON.stringify({ type: "service_account", project_id: "white-glove-itineraries", private_key: privateKey, client_email: "push@white-glove-itineraries.iam.gserviceaccount.com", token_uri: "https://oauth2.googleapis.com/token" });

let lb: Loopback;
const cmd: Cmd = ((args: (string | number)[]) => lb.raw(args)) as never;
const chatKey = (group: string) => "white-glove:trip-group:" + group;
const chatRows = async (group: string) => ((await lb.raw(["LRANGE", chatKey(group), 0, -1])) as string[]).map((r) => JSON.parse(r) as Record<string, unknown>);
const raw = async (group: string) => (await lb.raw(["GET", "white-glove:trip-call:" + group])) as string | null;
const NOW = 1_800_000_000_000;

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
    { id: "trip1", name: "Rome", shareId: TRIP_SHARE, route: [], createdAt: now, updatedAt: now, travelerShares: { t1: DINA_DOOR },
      itinerary: itinerary("Rome", [{ id: "t1", name: "Dina Cohen", email: DINA, hasOwnAccess: true }, { id: "t2", name: "Moshe Cohen" }, { id: "t3", name: "Avi Levi" }]) },
    { id: "trip2", name: "Paris", shareId: TRIP2_SHARE, route: [], createdAt: now, updatedAt: now, itinerary: itinerary("Paris", [{ id: "p1", name: "Sara Katz" }]) },
  ];
  await lb.raw(["SET", "white-glove:account:" + OWNER, JSON.stringify(account(OWNER))]);
  await lb.raw(["SET", "white-glove:account:" + DINA, JSON.stringify(account(DINA))]);
  await lb.raw(["SET", "white-glove:account-data:" + OWNER, JSON.stringify({ route: [], favorites: [], trips, activeTripId: "trip1", updatedAt: now })]);
  await lb.raw(["SET", "white-glove:account-data:" + DINA, JSON.stringify({ route: [], favorites: [], updatedAt: now })]);
  await lb.raw(["SET", "white-glove:itinerary-share:" + TRIP_SHARE, JSON.stringify({ ownerEmail: OWNER, kind: "client" })]);
  await lb.raw(["SET", "white-glove:itinerary-share:" + TRIP2_SHARE, JSON.stringify({ ownerEmail: OWNER, kind: "client" })]);
  await lb.raw(["SET", "white-glove:traveler-share:" + DINA_DOOR, JSON.stringify({ ownerEmail: OWNER, tripId: "trip1", travelerId: "t1", invitedEmail: DINA })]);
  await lb.raw(["SET", "white-glove:traveler-invites:" + DINA, JSON.stringify([DINA_DOOR])]);
}
function req(url: string, init: { body?: unknown; bearer?: string; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": "10.6.0." + Math.floor(Math.random() * 250), ...(init.headers ?? {}) };
  const body = init.body === undefined ? undefined : JSON.stringify(init.body);
  if (body !== undefined) headers["content-type"] = "application/json";
  if (init.bearer) headers.authorization = "Bearer " + init.bearer;
  return new NextRequest(new URL(url, "https://whitegloveitineraries.com"), { method: body === undefined ? "GET" : "POST", headers, body });
}
const ok = <T,>(o: { ok: boolean; value?: T; status?: number; error?: string }): T => { assert.equal(o.ok, true, "expected ok, got " + o.status + " " + o.error); return o.value as T; };

describe("2.0.6 server fixes: the store (real redis)", { skip: !available && "redis-server is not installed" }, () => {
  before(async () => {
    lb = await startLoopback();
    process.env.UPSTASH_REDIS_REST_URL = lb.url;
    process.env.UPSTASH_REDIS_REST_TOKEN = lb.token;
  });
  after(async () => { await lb?.stop(); });

  test("1. a callee's failed Accept (join, then end) does not delete the call: it rings again for the caller", async () => {
    const g = "s1";
    const { call } = await startCall(cmd, g, "alice", NOW, "Alice A");
    await joinCallWithChange(cmd, g, "bob", call.id, NOW + 1000);
    const ended = await endCallWithChange(cmd, g, "bob", call.id, NOW + 1100);
    assert.equal(ended.over, null);
    const left = await readCall(cmd, g, NOW + 1200);
    assert.ok(left, "the call is still there");
    assert.equal(left!.state, "ringing");
    assert.deepEqual(left!.joined, []);
    assert.ok(left!.expiresAt >= NOW + 1100 + RING_SECONDS * 1000, "rings for at least 90 s more");
    // The caller's own join still works (it used to be 409 call_gone) and a second callee can still answer.
    assert.ok((await joinCallWithChange(cmd, g, "alice", call.id, NOW + 12_000)).call);
    const second = await joinCallWithChange(cmd, g, "carol", call.id, NOW + 13_000);
    assert.equal(second.call!.state, "active");
    assert.equal(second.answered, true);
    assert.deepEqual(await chatRows(g), [], "no history entry while the call is alive");
  });

  test("1. a callee who leaves while the caller is on the call puts it back to ringing, with the ring extended", async () => {
    const g = "s1b";
    const { call } = await startCall(cmd, g, "alice", NOW);
    await joinCallWithChange(cmd, g, "alice", call.id, NOW + 500);
    await joinCallWithChange(cmd, g, "bob", call.id, NOW + 1000);
    assert.equal((await readCall(cmd, g, NOW + 1100))!.state, "active");
    await endCallWithChange(cmd, g, "bob", call.id, NOW + 1500); // left within 5 s: never connected
    const after = (await readCall(cmd, g, NOW + 1600))!;
    assert.equal(after.state, "ringing");
    assert.deepEqual(after.joined, ["alice"]);
    assert.equal(after.answeredAt, undefined, "a join that lasted under 5 s was not an answer");
    assert.ok(after.expiresAt >= NOW + 1500 + RING_SECONDS * 1000);
  });

  test("1. endCall is idempotent: a repeat, a member who never joined, and a stale callId change nothing", async () => {
    const g = "s2";
    const { call } = await startCall(cmd, g, "alice", NOW);
    await joinCallWithChange(cmd, g, "alice", call.id, NOW + 100);
    await joinCallWithChange(cmd, g, "bob", call.id, NOW + 200);
    await joinCallWithChange(cmd, g, "carol", call.id, NOW + 300);
    const first = await endCallWithChange(cmd, g, "bob", call.id, NOW + 9000);
    assert.equal(first.over, null);
    const stored = await raw(g);
    for (let i = 0; i < 3; i++) {
      const again = await endCallWithChange(cmd, g, "bob", call.id, NOW + 9100 + i);
      assert.equal(again.over, null);
      assert.equal(await raw(g), stored, "byte-for-byte unchanged");
    }
    assert.equal((await endCallWithChange(cmd, g, "dave", call.id, NOW + 9200)).over, null); // never joined
    assert.equal(await raw(g), stored);
    const stale = await endCallWithChange(cmd, g, "alice", "00000000-0000-4000-8000-000000000000", NOW + 9300);
    assert.deepEqual(stale, { over: null, call: null });
    assert.equal(await raw(g), stored, "a stale callId never touches the current call");
    assert.deepEqual((await readCall(cmd, g, NOW + 9400))!.joined, ["alice", "carol"]);
  });

  test("1. multi-participant: each leaves alone; the call goes on until the last one is out", async () => {
    const g = "s3";
    const { call } = await startCall(cmd, g, "alice", NOW, "Alice A");
    for (const [i, m] of ["alice", "bob", "carol"].entries()) await joinCallWithChange(cmd, g, m, call.id, NOW + 1000 + i * 1000);
    // The caller hangs up while two are on it: the call stays for them.
    assert.equal((await endCallWithChange(cmd, g, "alice", call.id, NOW + 20_000)).over, null);
    const mid = (await readCall(cmd, g, NOW + 20_001))!;
    assert.deepEqual(mid.joined, ["bob", "carol"]);
    assert.equal(mid.state, "active");
    assert.equal((await endCallWithChange(cmd, g, "alice", call.id, NOW + 20_100)).over, null, "the caller's second end changes nothing");
    // App 2.1.12 (NAT-069): bob leaves and only carol is left on an answered call, so it ends for her too.
    assert.equal((await endCallWithChange(cmd, g, "bob", call.id, NOW + 30_000)).over, "ended");
    assert.equal(await readCall(cmd, g, NOW + 30_001), null);
    const last = await endCallWithChange(cmd, g, "carol", call.id, NOW + 62_000);
    assert.equal(last.over, null);
    assert.equal(await readCall(cmd, g, NOW + 62_001), null);
    assert.equal((await endCallWithChange(cmd, g, "carol", call.id, NOW + 62_100)).over, null);
    const rows = await chatRows(g);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].text, "ended:28"); // first callee (bob) joined at +2 s, the call ended at +30 s
    assert.equal(rows[0].durationMs, 28_000);
  });

  test("1. the caller cancelling an unanswered ring ends it for everyone (cancelled), once", async () => {
    const g = "s4";
    const { call } = await startCall(cmd, g, "alice", NOW, "Alice A");
    const first = await endCallWithChange(cmd, g, "alice", call.id, NOW + 4000);
    assert.equal(first.over, "cancelled");
    assert.equal(await readCall(cmd, g, NOW + 4001), null);
    assert.equal((await endCallWithChange(cmd, g, "alice", call.id, NOW + 4100)).over, null);
    const rows = await chatRows(g);
    assert.deepEqual(rows.map((r) => r.text), ["missed"]);
  });

  test("2. a repeated join is the same call every time; the caller joins after a callee's failed Accept", async () => {
    const g = "s5";
    const { call } = await startCall(cmd, g, "alice", NOW);
    const a = await joinCallWithChange(cmd, g, "bob", call.id, NOW + 1000);
    const b = await joinCallWithChange(cmd, g, "bob", call.id, NOW + 1500);
    const c = await joinCallWithChange(cmd, g, "bob", call.id, NOW + 2000);
    assert.equal(a.answered, true);
    assert.equal(b.answered, false);
    assert.equal(c.answered, false);
    for (const r of [a, b, c]) { assert.equal(r.call!.id, call.id); assert.deepEqual(r.call!.joined, ["bob"]); }
    assert.equal(c.call!.answeredAt, NOW + 1000, "the answer time stays the first join");
  });

  test("2. a decline affects only the decliner; it never deletes the call while others can still answer", async () => {
    const g = "s6";
    const { call } = await startCall(cmd, g, "alice", NOW);
    assert.equal((await declineCallWithChange(cmd, g, "bob", call.id, NOW + 1000)).changed, true);
    assert.equal((await declineCallWithChange(cmd, g, "bob", call.id, NOW + 1100)).changed, false);
    const after = (await readCall(cmd, g, NOW + 1200))!;
    assert.deepEqual(after.declined, ["bob"]);
    assert.equal(viewFor(after, "bob"), null);
    assert.ok(viewFor(after, "carol"), "carol still sees the ring");
    assert.equal(everyoneDeclined(after, ["alice", "bob", "carol"]), false);
    // Someone who had joined and then declines just leaves (a failed Accept); the caller is still waited for.
    await joinCallWithChange(cmd, g, "carol", call.id, NOW + 2000);
    const left = await declineCallWithChange(cmd, g, "carol", call.id, NOW + 2100);
    assert.equal(left.changed, true);
    const ring = (await readCall(cmd, g, NOW + 2200))!;
    assert.equal(ring.state, "ringing");
    assert.deepEqual(ring.joined, []);
    assert.equal(everyoneDeclined(ring, ["alice", "bob", "carol"]), true);
  });

  test("2. everyone but the caller declined: the ring ends, one 'declined' entry, a repeat writes nothing more", async () => {
    const g = "s7";
    const { call } = await startCall(cmd, g, "alice", NOW, "Alice A");
    await declineCallWithChange(cmd, g, "bob", call.id, NOW + 1000);
    await declineCallWithChange(cmd, g, "carol", call.id, NOW + 1100);
    const stored = (await readCall(cmd, g, NOW + 1200))!;
    assert.equal(everyoneDeclined(stored, ["alice", "bob", "carol"]), true);
    await endDeclinedCall(cmd, g, stored, NOW + 1300);
    await endDeclinedCall(cmd, g, stored, NOW + 1400);
    assert.equal(await readCall(cmd, g, NOW + 1500), null);
    assert.deepEqual((await chatRows(g)).map((r) => r.text), ["declined"]);
  });

  test("5. history: ended:<seconds> with durationMs, missed on expiry, once per call, no push, in the General chat shape", async () => {
    const g = "s8";
    const a = await startCall(cmd, g, "alice", NOW, "Alice A");
    // Expiry: nobody answered. The next read of the call writes "missed" (at the ring's end) and forgets the call.
    assert.equal(await readCall(cmd, g, NOW + RING_SECONDS * 1000 + 1), null);
    assert.equal(await readCall(cmd, g, NOW + RING_SECONDS * 1000 + 2), null);
    await endCallWithChange(cmd, g, "alice", a.call.id, NOW + RING_SECONDS * 1000 + 3);
    let rows = await chatRows(g);
    assert.equal(rows.length, 1);
    assert.deepEqual({ id: rows[0].id, memberId: rows[0].memberId, name: rows[0].name, channel: rows[0].channel, kind: rows[0].kind, text: rows[0].text, at: rows[0].at },
      { id: a.call.id, memberId: "alice", name: "Alice A", channel: "general", kind: "call", text: "missed", at: new Date(NOW + RING_SECONDS * 1000).toISOString() });
    assert.equal("durationMs" in rows[0], false);
    assert.match(String(rows[0].id), /^[a-f0-9-]{36}$/, "an id the chat's after/report checks accept");
    // A connected call that the caller ends: ended:<sec>.
    const t1 = NOW + 200_000;
    const b = await startCall(cmd, g, "alice", t1, "Alice A");
    await joinCallWithChange(cmd, g, "alice", b.call.id, t1 + 500);
    await joinCallWithChange(cmd, g, "bob", b.call.id, t1 + 10_000);
    await endCallWithChange(cmd, g, "bob", b.call.id, t1 + 100_000);
    await endCallWithChange(cmd, g, "alice", b.call.id, t1 + 100_500);
    rows = await chatRows(g);
    assert.equal(rows.length, 2);
    assert.equal(rows[1].text, "ended:90");
    assert.equal(rows[1].durationMs, 90_000);
    // The chat's own reader sees the entry as a message of kind "call" in General (same list and shape).
    const { readTripGroup } = await import("../lib/trip-group-store");
    const viaChat = await readTripGroup(g);
    assert.deepEqual(viaChat.map((m) => m.kind), ["call", "call"]);
    assert.equal(viaChat[1].channel, "general");
    // Nothing in the call code sends a push or goes through the chat send.
    const source = readFileSync("lib/trip-call-store.ts", "utf8");
    assert.doesNotMatch(source, /fcm-notify|notifyTripChatPush|sendTripGroup|postTripGroupMessage/);
  });

  test("5. an expired connected call keeps its length (to the last join), and old calls without a name still write an entry", async () => {
    const entry = callHistoryEntry({ id: "11111111-1111-4111-8111-111111111111", startedBy: "alice", state: "active", joined: ["bob"], declined: [], answeredAt: NOW + 1000, expiresAt: NOW + 5000 + ACTIVE_SECONDS * 1000 }, "expired", NOW + 9_999_999_999);
    assert.equal(entry.text, "ended:4");
    assert.equal(entry.name, "");
    const declined = callHistoryEntry({ id: "11111111-1111-4111-8111-111111111111", startedBy: "alice", state: "ringing", joined: [], declined: ["bob"], expiresAt: NOW }, "declined", NOW);
    assert.equal(declined.text, "declined");
  });

  test("2.0.9 item 6. lastCall: declined, missed (cancelled and expired) and ended, for the caller only, for 60 s", async () => {
    // declined by everyone rung
    let g = "l1";
    let { call } = await startCall(cmd, g, "alice", NOW, "Alice A");
    await endDeclinedCall(cmd, g, call, NOW + 5000);
    assert.equal(await readCall(cmd, g, NOW + 5100), null, "no open call");
    assert.deepEqual(await readLastCall(cmd, g, "alice", NOW + 6000), { callId: call.id, reason: "declined", endedAt: new Date(NOW + 5000).toISOString() });
    assert.equal(await readLastCall(cmd, g, "bob", NOW + 6000), null, "only the caller is told");
    assert.equal(await readLastCall(cmd, g, "alice", NOW + 5000 + 61_000), null, "after a minute it is gone");
    // the caller cancels before anyone answers: missed
    g = "l2";
    ({ call } = await startCall(cmd, g, "alice", NOW));
    assert.equal((await endCallWithChange(cmd, g, "alice", call.id, NOW + 3000)).over, "cancelled");
    assert.equal((await readLastCall(cmd, g, "alice", NOW + 3100))!.reason, "missed");
    // nobody answers before the ring runs out: missed, found by the status read
    g = "l3";
    ({ call } = await startCall(cmd, g, "alice", NOW));
    assert.equal(await readCall(cmd, g, NOW + RING_SECONDS * 1000 + 1), null);
    assert.deepEqual((await readLastCall(cmd, g, "alice", NOW + RING_SECONDS * 1000 + 2))!.callId, call.id);
    assert.equal((await readLastCall(cmd, g, "alice", NOW + RING_SECONDS * 1000 + 2))!.reason, "missed");
    // answered, then everyone leaves: ended
    g = "l4";
    ({ call } = await startCall(cmd, g, "alice", NOW));
    await joinCallWithChange(cmd, g, "alice", call.id, NOW + 500);
    await joinCallWithChange(cmd, g, "bob", call.id, NOW + 1000);
    // App 2.1.12 (NAT-069): bob's hang-up ends the answered 2-person call, so the caller is told it ended.
    await endCallWithChange(cmd, g, "bob", call.id, NOW + 20_000);
    assert.equal((await readLastCall(cmd, g, "alice", NOW + 20_100))!.reason, "ended");
    await endCallWithChange(cmd, g, "alice", call.id, NOW + 21_000);
    assert.equal((await readLastCall(cmd, g, "alice", NOW + 21_100))!.reason, "ended");
  });

  test("2.0.9 item 6. lastCall keeps no other data: an id, a reason and a time", async () => {
    const g = "l5";
    const { call } = await startCall(cmd, g, "alice", NOW);
    await endCallWithChange(cmd, g, "alice", call.id, NOW + 1000);
    assert.deepEqual(Object.keys((await readLastCall(cmd, g, "alice", NOW + 1100))!).sort(), ["callId", "endedAt", "reason"]);
  });

  test("a call stored by an older server (no new fields) is still read, joined and ended", async () => {
    const g = "s9";
    const old: StoredCall = { id: "22222222-2222-4222-8222-222222222222", startedBy: "alice", state: "ringing", joined: [], declined: [], expiresAt: NOW + 60_000 };
    await lb.raw(["SET", "white-glove:trip-call:" + g, JSON.stringify(old), "EX", 120]);
    assert.ok((await joinCallWithChange(cmd, g, "bob", old.id, NOW)).call);
    // App 2.1.12 (NAT-069): the caller's hang-up ends the answered call for bob too.
    assert.equal((await endCallWithChange(cmd, g, "alice", old.id, NOW + 1000)).over, "ended");
    assert.equal((await endCallWithChange(cmd, g, "bob", old.id, NOW + 2000)).over, null);
  });
});

describe("2.0.6 server fixes: routes, pushes and sign-in (real redis, stubbed FCM)", { skip: !available && "redis-server is not installed" }, () => {
  type L = typeof import("../lib/traveler-identity");
  let I: L;
  let moshe: { accessToken: string; participant: { id: string } };
  let dina: { accessToken: string; participant: { id: string } };
  let org: { accessToken: string; participant: { id: string } };
  let issued: { code: string };
  let chat: typeof import("../app/api/trip-group/route");
  let calls: typeof import("../lib/trip-call-route");

  before(async () => {
    lb = await startLoopback();
    process.env.UPSTASH_REDIS_REST_URL = lb.url;
    process.env.UPSTASH_REDIS_REST_TOKEN = lb.token;
    process.env.WGI_IDENTITY_SECRET = "test-identity-secret-0123456789abcdef";
    process.env.WHITE_GLOVE_SESSION_SECRET = "test-session-secret-0123456789abcdef";
    process.env.WGI_TRAVELER_CODES = "1";
    await seed();
    I = await import("../lib/traveler-identity");
    chat = await import("../app/api/trip-group/route");
    calls = await import("../lib/trip-call-route");
    issued = (await I.issuePersonalCode(OWNER, "trip1", "t2"))!;
    moshe = ok(await I.redeemForNative(TRIP_SHARE, issued.code));
    dina = ok(await I.loginForNative(DINA, PASSWORD, null));
    org = ok(await I.loginForNative(OWNER, PASSWORD, TRIP_SHARE));
  });
  after(async () => { await lb?.stop(); });

  const call = async (bearer: string, body: Record<string, unknown>, status = 200) => {
    const res = await calls.handleTripCall(req("/api/trip-group/calls", { body: { code: TRIP_SHARE, ...body }, bearer }), { env: CFG });
    assert.equal(res.status, status, JSON.stringify(body) + " -> " + res.status);
    return res.json() as Promise<Record<string, any>>;
  };
  const read = async (bearer: string, headers: Record<string, string> = {}, extra: Record<string, unknown> = {}) => {
    const res = await chat.POST(req("/api/trip-group", { body: { code: TRIP_SHARE, action: "read", ...extra }, bearer, headers }));
    assert.equal(res.status, 200);
    return res.json() as Promise<Record<string, any>>;
  };
  const reset = async () => { await lb.raw(["DEL", "white-glove:trip-call:" + (await I.tripGroup(OWNER, "trip1"))]); };

  test("1+2. over the route: failed Accept, repeated join and end, caller join 200, history once", async () => {
    await reset();
    const started = await call(dina.accessToken, { action: "start" });
    const id = started.call.id as string;
    // Moshe's Accept: join, join again (200 both, a token each time), then the old app's end.
    const j1 = await call(moshe.accessToken, { action: "join", callId: id });
    const j2 = await call(moshe.accessToken, { action: "join", callId: id });
    assert.ok(j1.connection.token && j2.connection.token);
    assert.equal(j2.call.id, id);
    assert.deepEqual(await call(moshe.accessToken, { action: "end", callId: id }), { ok: true, call: null });
    assert.deepEqual(await call(moshe.accessToken, { action: "end", callId: id }), { ok: true, call: null }); // twice: no error
    // The caller's own join is 200 (it was 409 call_gone), and the call is still on for her.
    const dj = await call(dina.accessToken, { action: "join", callId: id });
    assert.ok(dj.connection.token);
    const status = await call(dina.accessToken, { action: "status" });
    assert.equal(status.call.id, id);
    // The caller hangs up twice: ok both times, one history entry.
    await call(dina.accessToken, { action: "end", callId: id });
    await call(dina.accessToken, { action: "end", callId: id });
    assert.equal((await call(dina.accessToken, { action: "status" })).call, null);
    const withEntries = await read(dina.accessToken, { "x-wgi-call-entries": "1" });
    const entries = (withEntries.messages as Record<string, any>[]).filter((m) => m.kind === "call" && m.id === id);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].text, "missed");
    assert.equal(entries[0].memberId, dina.participant.id);
  });

  test("2.0.9 item 6. over the route: status keeps call:null and adds lastCall for the caller for a minute after a cancel", async () => {
    await reset();
    const started = await call(dina.accessToken, { action: "start" });
    const id = started.call.id as string;
    const during = await call(dina.accessToken, { action: "status" });
    assert.equal(during.call.id, id);
    assert.equal("lastCall" in during, false, "no lastCall while the call is open");
    // The caller cancels before anyone answers: the ring ends, and her next status check says why.
    await call(dina.accessToken, { action: "end", callId: id });
    const after = await call(dina.accessToken, { action: "status" });
    assert.equal(after.ok, true);
    assert.equal(after.call, null, "old apps still read this as no call");
    assert.equal(after.lastCall.callId, id);
    assert.equal(after.lastCall.reason, "missed");
    assert.ok(Date.parse(after.lastCall.endedAt) > 0);
    // Someone else's status stays exactly as before.
    assert.deepEqual(await call(moshe.accessToken, { action: "status" }), { ok: true, call: null });
    assert.deepEqual(await call(org.accessToken, { action: "status" }), { ok: true, call: null });
    // A fresh call by the caller shows the new call, without the old note.
    const again = await call(dina.accessToken, { action: "start" });
    assert.notEqual(again.call.id, id);
    assert.equal("lastCall" in (await call(dina.accessToken, { action: "status" })), false);
    await reset();
  });

  test("5. call entries reach only clients that draw them: app 2.0.6+, or X-WGI-Call-Entries: 1", async () => {
    const group = await I.tripGroup(OWNER, "trip1");
    const id = "33333333-3333-4333-8333-333333333333";
    await cmd(["EVAL", "redis.call('RPUSH',KEYS[1],ARGV[1]); return 1", 1, chatKey(group), JSON.stringify({ id, memberId: dina.participant.id, name: "Dina", at: new Date().toISOString(), channel: "general", kind: "call", text: "ended:42", durationMs: 42_000 })]);
    const hasEntry = (r: Record<string, any>) => (r.messages as { id: string }[]).some((m) => m.id === id);
    assert.equal(hasEntry(await read(moshe.accessToken, { "x-wgi-client": "native/2.0.6" })), true);
    assert.equal(hasEntry(await read(moshe.accessToken, { "x-wgi-client": "native/2.1.0" })), true);
    assert.equal(hasEntry(await read(moshe.accessToken, { "x-wgi-call-entries": "1" })), true);
    for (const h of [{}, { "x-wgi-client": "native/2.0.5" }, { "x-wgi-client": "native/2.0.3" }, { "x-wgi-client": "native/1.9.9" }, { "x-wgi-client": "web" }]) {
      assert.equal(hasEntry(await read(moshe.accessToken, h as Record<string, string>)), false, JSON.stringify(h));
    }
    // peek: an older client never sees the entry as the newest message; a 2.0.6 client does.
    const peek = async (headers: Record<string, string>) => (await (await chat.POST(req("/api/trip-group", { body: { code: TRIP_SHARE, action: "peek" }, bearer: moshe.accessToken, headers }))).json()) as { newestId?: string };
    assert.equal((await peek({ "x-wgi-client": "native/2.0.6" })).newestId, id);
    assert.notEqual((await peek({ "x-wgi-client": "native/2.0.5" })).newestId, id);
    // poll: when the only newer row is a call entry, an older client gets unchanged; a 2.0.6 client gets the list.
    const all = await read(moshe.accessToken, { "x-wgi-client": "native/2.0.5" });
    const lastVisible = (all.messages as { id: string }[]).at(-1)?.id;
    if (lastVisible) {
      const polled = await read(moshe.accessToken, { "x-wgi-client": "native/2.0.5" }, { after: lastVisible });
      assert.equal(polled.unchanged, true);
    }
    // The caller's own entry is theirs: "mine" is true for the caller, so it never lights their unread dot.
    const mine = async (bearer: string) => (await (await chat.POST(req("/api/trip-group", { body: { code: TRIP_SHARE, action: "peek" }, bearer, headers: { "x-wgi-client": "native/2.0.6" } }))).json()) as { mine?: boolean };
    assert.equal((await mine(dina.accessToken)).mine, true);
    // Sending a message returns the list without entries for an older client too.
    const sent = await chat.POST(req("/api/trip-group", { body: { code: TRIP_SHARE, action: "send", text: "hello" }, bearer: moshe.accessToken, headers: { "x-wgi-client": "native/2.0.5" } }));
    assert.equal(hasEntry(await sent.json() as Record<string, any>), false);
  });

  test("5. wantsCallEntries and withoutCallEntries", () => {
    const h = (v: Record<string, string>) => new Headers(v);
    assert.deepEqual([...CALL_ENTRY_MIN_APP_VERSION], [2, 0, 6]);
    assert.equal(wantsCallEntries(h({ "x-wgi-client": "native/2.0.6" })), true);
    assert.equal(wantsCallEntries(h({ "x-wgi-client": "native/2.0.10" })), true);
    assert.equal(wantsCallEntries(h({ "x-wgi-client": "native/2.0.5" })), false);
    assert.equal(wantsCallEntries(h({ "x-wgi-client": "native/10.0.0" })), true);
    assert.equal(wantsCallEntries(h({})), false);
    assert.equal(wantsCallEntries(h({ "x-wgi-client": "native/" })), false);
    assert.equal(wantsCallEntries(h({ "x-wgi-call-entries": "1" })), true);
    assert.deepEqual(withoutCallEntries([{ kind: "call" as const }, { kind: undefined }, { kind: "image" as const }]), [{ kind: undefined }, { kind: "image" }]);
  });

  test("3. call pushes: versionCode 113 and up are data-only with callerName; older builds keep exactly their payload", async () => {
    const group = await I.tripGroup(OWNER, "trip1");
    const register = await import("../app/api/push/register/route");
    const settings = { enabled: true, types: { chat: true, update: true, call: true } };
    const toks = { new113: "tok-vc113-aaaaaaaaaaaaaaaaaaaaaaaa", new114: "tok-vc114-bbbbbbbbbbbbbbbbbbbbbbbb", old112: "tok-vc112-cccccccccccccccccccccccc", none: "tok-none-dddddddddddddddddddddddd" };
    const regs: [string, string, number | undefined, string][] = [
      [moshe.accessToken, toks.new113, 113, "2.0.6"], [dina.accessToken, toks.new114, 114, "2.0.7"], [org.accessToken, toks.old112, 112, "2.0.5"],
    ];
    for (const [bearer, token, versionCode, appVersion] of regs) {
      const res = await register.POST(req("/api/push/register", { body: { token, platform: "android", locale: "en", timeZone: "UTC", appVersion, ...(versionCode ? { versionCode } : {}), settings }, bearer }));
      assert.equal(res.status, 200);
    }
    const { notifyTripCallPush } = await import("../lib/fcm-notify");
    process.env.FCM_SERVICE_ACCOUNT_JSON = SERVICE_ACCOUNT;
    resetFcmCache();
    try {
      const sentBodies: { token: string; message: Record<string, any> }[] = [];
      const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("oauth2")) return new Response(JSON.stringify({ access_token: "ya29.test", expires_in: 3600 }), { status: 200 });
        const message = JSON.parse(String(init?.body ?? "{}")).message;
        sentBodies.push({ token: message.token, message });
        return new Response("{}", { status: 200 });
      }) as typeof fetch;
      const expiresAt = new Date(Date.now() + 60_000).toISOString();
      await notifyTripCallPush({ group, callerId: "someone-else", callerName: "Ana", shareId: TRIP_SHARE, callId: "call-xyz", expiresAt }, fetcher);
      const by = (t: string) => sentBodies.find((s) => s.token === t)!.message;
      for (const t of [toks.new113, toks.new114]) {
        const m = by(t);
        assert.equal("notification" in m, false, "data-only");
        assert.equal(m.android.priority, "HIGH");
        assert.equal(m.android.ttl, "60s");
        assert.deepEqual(m.data, { type: "call", trip: m.data.trip, route: "chat", callerName: "Ana", sender: "Ana", preview: m.data.preview, callId: "call-xyz", expiresAt, channelId: "wgi-calls", tag: "call-call-xyz" });
        for (const k of ["title", "text", "message"]) assert.equal(k in m.data, false, k);
        for (const v of Object.values(m.data)) assert.equal(typeof v, "string");
      }
      const old = by(toks.old112);
      assert.equal(old.android.ttl, "86400s");
      assert.deepEqual(old.data, { type: "call", trip: old.data.trip, route: "chat", title: "Ana", text: "Trip voice call", rowId: "", callId: "call-xyz", expiresAt, message: "Trip voice call", channelId: "wgi-calls", sender: "Ana", preview: "Trip voice call", tag: "call-call-xyz" });
    } finally {
      delete process.env.FCM_SERVICE_ACCOUNT_JSON;
      resetFcmCache();
      const unregister = await import("../app/api/push/unregister/route");
      for (const [bearer, token] of regs.map((r) => [r[0], r[1]] as const)) await unregister.POST(req("/api/push/unregister", { body: { token }, bearer }));
    }
  });

  test("3. callRingData and readsCallerName: the versionCode split, including missing and invalid values", () => {
    const base = readRegistration({ token: "x".repeat(40), platform: "android", locale: "he", timeZone: "UTC", appVersion: "2.0.5", settings: { enabled: true, types: { call: true } } }, "SHARE12345")!.registration;
    const withCode = (versionCode: number | null | undefined) => ({ ...base, versionCode });
    assert.equal(CALLER_NAME_VERSION_CODE, 113);
    for (const [vc, expected] of [[113, true], [114, true], [200, true], [112, false], [111, false], [null, false], [undefined, false]] as const) assert.equal(readsCallerName(withCode(vc as number)), expected, String(vc));
    const input = { shareId: "SHARE12345", callerName: "Dina", callId: "c1", expiresAt: "2027-01-01T00:00:00.000Z" };
    assert.equal(callRingData(withCode(113), input).title, undefined);
    assert.equal(callRingData(withCode(113), input).callerName, "Dina");
    const legacy = callRingData(withCode(112), input);
    assert.equal(legacy.title, "Dina");
    assert.equal(legacy.text, "שיחה קולית מהטיול"); // the device's language, as before
    assert.equal("callerName" in legacy, false);
    assert.equal(callRingData(withCode(113), { ...input, callerName: "" }).callerName, "Trip call");
  });

  test("4. redeem accepts a personal code with no shareId, and still takes one; a wrong shareId or code is refused as before", async () => {
    const { POST } = await import("../app/api/native/v1/identity/redeem/route");
    const post = (body: unknown) => POST(req("/api/native/v1/identity/redeem", { body }));
    const withShare = await (await post({ shareId: TRIP_SHARE, personalCode: issued.code })).json() as Record<string, any>;
    for (const body of [{ personalCode: issued.code }, { shareId: null, personalCode: issued.code.toLowerCase().replace(/-/g, "") }, { shareId: "", personalCode: issued.code }]) {
      const res = await post(body);
      assert.equal(res.status, 200, JSON.stringify(body));
      const json = await res.json() as Record<string, any>;
      assert.equal(json.participant.id, withShare.participant.id);
      assert.equal(json.participant.name, "Moshe Cohen");
      assert.equal(json.tokenType, "Bearer");
      assert.ok(json.accessToken && json.refreshToken);
      assert.ok(json.participant.trip.shareId, "the trip's share id comes back");
      assert.deepEqual(Object.keys(json).sort(), Object.keys(withShare).sort(), "same response shape");
      // The new token works.
      const status = await calls.handleTripCall(req("/api/trip-group/calls", { body: { code: json.participant.trip.shareId, action: "status" }, bearer: json.accessToken }), { env: CFG });
      assert.equal(status.status, 200);
    }
    assert.equal((await post({ personalCode: "ZZZZ-ZZZZ-ZZ" })).status, 404);
    assert.equal((await (await post({ personalCode: "ZZZZ-ZZZZ-ZZ" })).json() as Record<string, any>).error, "code-not-recognized");
    assert.equal((await post({ shareId: TRIP2_SHARE, personalCode: issued.code })).status, 404); // a shareId that is sent must match the code's trip
    assert.equal((await post({ shareId: "no good", personalCode: issued.code })).status, 400);
    assert.equal((await post({ shareId: TRIP_SHARE })).status, 400);
    assert.equal((await post({})).status, 400);
  });
});
