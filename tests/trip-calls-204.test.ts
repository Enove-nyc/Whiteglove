/**
 * App 2.0.4 voice calls: LiveKit token minting (HS256 via Web Crypto), env-only config,
 * the one-call-per-trip store, and the route's "not available yet" answer with no keys.
 * Nothing here talks to LiveKit or Redis: the store runs on an in-memory command stub.
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, test } from "node:test";
import { NextRequest } from "next/server";
import { liveKitConfig, mintLiveKitToken } from "@/lib/livekit-token";
import { declineCall, endCall, extendRing, joinCall, readCall, startCall, viewFor, RING_SECONDS, type Cmd } from "@/lib/trip-call-store";
import { readFileSync } from "node:fs";
import { ringPollOutcome, RING_POLL_MS } from "../components/companion/TripCallButton";
import { CALL_COPY } from "@/lib/trip-page-copy";
import { handleTripCall } from "@/lib/trip-call-route";

function memoryCmd(): Cmd {
  const m = new Map<string, string>();
  return (async (args: (string | number)[]) => {
    const [op, k, v] = args as string[];
    if (op === "GET") return (m.get(k) ?? null) as never;
    if (op === "SET") { m.set(k, v); return "OK" as never; }
    if (op === "DEL") { m.delete(k); return 1 as never; }
    throw new Error("unexpected " + op);
  }) as Cmd;
}
const CFG = { LIVEKIT_API_KEY: "APIkey123", LIVEKIT_API_SECRET: "s3cret-for-tests-only", LIVEKIT_URL: "wss://wgi-test.livekit.cloud" };

describe("config comes only from env", () => {
  test("missing any key means calls are off", () => {
    assert.equal(liveKitConfig({}), null);
    assert.equal(liveKitConfig({ ...CFG, LIVEKIT_API_SECRET: "" }), null);
    assert.equal(liveKitConfig({ ...CFG, LIVEKIT_URL: "https://example.com" }), null);
    assert.deepEqual(liveKitConfig(CFG), { apiKey: "APIkey123", apiSecret: "s3cret-for-tests-only", url: "wss://wgi-test.livekit.cloud" });
  });
});

describe("token", () => {
  test("HS256, signed with the secret, one room, microphone and camera", async () => {
    const cfg = liveKitConfig(CFG)!;
    const { token, expiresAt } = await mintLiveKitToken(cfg, { room: "wgi-g-1", identity: "m1", name: "Ana", nowSeconds: 1_800_000_000, ttlSeconds: 600 });
    const [h, p, s] = token.split(".");
    const expect = createHmac("sha256", CFG.LIVEKIT_API_SECRET).update(h + "." + p).digest("base64url");
    assert.equal(s, expect);
    const claims = JSON.parse(Buffer.from(p, "base64url").toString());
    assert.equal(claims.iss, "APIkey123");
    assert.equal(claims.sub, "m1");
    assert.equal(claims.video.room, "wgi-g-1");
    assert.deepEqual(claims.video.canPublishSources, ["microphone", "camera"]);
    assert.equal(claims.video.canPublishData, false);
    assert.equal(expiresAt, new Date((1_800_000_000 + 600) * 1000).toISOString());
  });
});

describe("one call per trip", () => {
  test("start rings others, second start returns the same call, join connects, last out ends it", async () => {
    const cmd = memoryCmd();
    const now = 1_000_000;
    const a = await startCall(cmd, "g", "alice", now);
    assert.equal(a.created, true);
    assert.equal(viewFor(a.call, "bob")!.incoming, true);
    assert.equal(viewFor(a.call, "alice")!.incoming, false);
    const again = await startCall(cmd, "g", "bob", now + 1);
    assert.equal(again.created, false);
    assert.equal(again.call.id, a.call.id);
    await joinCall(cmd, "g", "alice", a.call.id, now + 2);
    const joined = await joinCall(cmd, "g", "bob", a.call.id, now + 3);
    assert.equal(joined!.state, "active");
    // App 2.1.12 (NAT-069): in a 2-person call, one hang-up ends it for both.
    await endCall(cmd, "g", "alice", a.call.id, now + 4);
    assert.equal(await readCall(cmd, "g", now + 5), null);
    await endCall(cmd, "g", "bob", a.call.id, now + 6);
    assert.equal(await readCall(cmd, "g", now + 7), null);
  });
  test("an unanswered call expires; a decline hides it for that member only", async () => {
    const cmd = memoryCmd();
    const { call } = await startCall(cmd, "g", "alice", 0);
    await declineCall(cmd, "g", "bob", call.id, 1);
    const stored = await readCall(cmd, "g", 2);
    assert.equal(viewFor(stored, "bob"), null);
    assert.ok(viewFor(stored, "carol"));
    assert.equal(await readCall(cmd, "g", 91_000), null);
    assert.equal(await joinCall(cmd, "g", "bob", call.id, 91_000), null);
  });
});

describe("route", () => {
  test("no LiveKit keys: 503 calls_unavailable before any trip lookup", async () => {
    const req = new NextRequest("https://www.whitegloveitineraries.com/api/trip-group/calls", {
      method: "POST", body: JSON.stringify({ code: "aB3xQ9zT0kLmNp", action: "status" }),
      headers: { "content-type": "application/json", origin: "https://www.whitegloveitineraries.com", host: "www.whitegloveitineraries.com" },
    });
    const res = await handleTripCall(req, { env: {}, cmd: memoryCmd() });
    assert.equal(res.status, 503);
    assert.equal((await res.json()).code, "calls_unavailable");
  });
  test("bad action and missing call id are refused", async () => {
    const mk = (b: unknown) => new NextRequest("https://www.whitegloveitineraries.com/api/trip-group/calls", { method: "POST", body: JSON.stringify(b), headers: { origin: "https://www.whitegloveitineraries.com", host: "www.whitegloveitineraries.com" } });
    assert.equal((await handleTripCall(mk({ code: "aB3xQ9zT0kLmNp", action: "video" }), { env: CFG })).status, 400);
    assert.equal((await handleTripCall(mk({ code: "aB3xQ9zT0kLmNp", action: "join" }), { env: CFG })).status, 400);
  });
});

describe("NAT-076: ringing has a 60-second hard cap from ringStartedAt", () => {
  test("a new call rings for 60 seconds and stores ringStartedAt", async () => {
    assert.equal(RING_SECONDS, 60);
    const cmd = memoryCmd();
    const { call } = await startCall(cmd, "g", "alice", 0);
    assert.equal(call.ringStartedAt, 0);
    assert.equal(call.expiresAt, 60_000);
    assert.ok(await readCall(cmd, "g", 59_000));
    assert.equal(await readCall(cmd, "g", 60_000), null);
  });
  test("caller status checks cannot keep a ringing call open past 60 seconds from ringStartedAt", async () => {
    const cmd = memoryCmd();
    const { call } = await startCall(cmd, "g", "alice", 0);
    await joinCall(cmd, "g", "alice", call.id, 1_000);
    const other = await extendRing(cmd, "g", "bob", 30_000);
    assert.equal(other!.expiresAt, 60_000);
    const mine = await extendRing(cmd, "g", "alice", 30_000);
    assert.equal(mine!.expiresAt, 90_000);
    assert.ok(await readCall(cmd, "g", 59_999));
    assert.equal(await readCall(cmd, "g", 60_000), null);
  });
  test("a connected call is not changed by a status check", async () => {
    const cmd = memoryCmd();
    const { call } = await startCall(cmd, "g", "alice", 0);
    await joinCall(cmd, "g", "alice", call.id, 1);
    const active = await joinCall(cmd, "g", "bob", call.id, 2);
    const after = await extendRing(cmd, "g", "alice", 3);
    assert.equal(after!.expiresAt, active!.expiresAt);
  });
  test("the call ring push is kept alive with after(), like the chat push", () => {
    const route = readFileSync("lib/trip-call-route.ts", "utf8");
    assert.match(route, /import\("next\/server"\)/);
    assert.doesNotMatch(route, /^import .* from "next\/server";/m, "the light path must not load next/server up front");
    assert.match(route, /keepAlive\(ring\);/);
    assert.match(route, /\{ after\(task\); \} catch \{ void task\(\); \}/);
    assert.doesNotMatch(route, /void notifyTripCallPush/);
    assert.match(route, /statusWithPresence\(cmd, member\.group, member\.id\)/);
    assert.match(readFileSync("lib/trip-group-post.ts", "utf8"), /else void import\("next\/server"\)\.then\(\(\{ after \}\) => \{ try \{ after\(push\); \} catch \{ void push\(\); \} \}/);
  });
  test("while ringing the caller checks every 15 seconds and shows No answer when the call is gone", () => {
    assert.equal(RING_POLL_MS, 15_000);
    const later = new Date(Date.now() + 60_000).toISOString();
    assert.equal(ringPollOutcome(200, null), "noAnswer");
    assert.equal(ringPollOutcome(200, { state: "ringing", expiresAt: new Date(Date.now() - 1).toISOString() }), "noAnswer");
    assert.equal(ringPollOutcome(200, { state: "ringing", expiresAt: later }), "keep");
    assert.equal(ringPollOutcome(200, { state: "active", expiresAt: later }), "keep");
    assert.equal(ringPollOutcome(null, null), "keep");
    assert.equal(ringPollOutcome(503, null), "keep");
    assert.equal(ringPollOutcome(429, null), "keep");
    const src = readFileSync("components/companion/TripCallButton.tsx", "utf8");
    assert.match(src, /setInterval\(/);
    assert.match(src, /setNote\(declined \? "declined" : "noAnswer"\)/);
    assert.match(src, /<p role="status" dir="auto"/);
    assert.equal(CALL_COPY.en.noAnswer, "No answer");
    assert.equal(CALL_COPY.es.noAnswer, "Sin respuesta");
    assert.equal(CALL_COPY.he.noAnswer, "אין מענה");
  });
});

describe("vc112 call over and idempotent decline (store)", () => {
  test("join reports answered only when it turns a ringing call active", async () => {
    const { joinCallWithChange } = await import("@/lib/trip-call-store");
    const cmd = memoryCmd();
    const { call } = await startCall(cmd, "g", "alice", 1000);
    const first = await joinCallWithChange(cmd, "g", "bob", call.id, 2000);
    assert.equal(first.answered, true);
    const again = await joinCallWithChange(cmd, "g", "carol", call.id, 3000);
    assert.equal(again.answered, false);
    assert.equal((await joinCallWithChange(cmd, "g", "bob", "00000000-0000-0000-0000-000000000000", 3000)).answered, false);
  });

  test("decline is idempotent: a repeat, the caller, or a gone call changes nothing", async () => {
    const { declineCallWithChange } = await import("@/lib/trip-call-store");
    const cmd = memoryCmd();
    const { call } = await startCall(cmd, "g", "alice", 1000);
    assert.equal((await declineCallWithChange(cmd, "g", "bob", call.id, 2000)).changed, true);
    assert.equal((await declineCallWithChange(cmd, "g", "bob", call.id, 3000)).changed, false);
    assert.equal((await declineCallWithChange(cmd, "g", "alice", call.id, 3000)).changed, false);
    assert.deepEqual((await readCall(cmd, "g", 3000))!.declined, ["bob"]);
    assert.equal((await declineCallWithChange(cmd, "g", "bob", call.id, 200_000)).changed, false); // expired
  });

  test("everyone declined means every member except the caller", async () => {
    const { declineCallWithChange, everyoneDeclined } = await import("@/lib/trip-call-store");
    const cmd = memoryCmd();
    const { call } = await startCall(cmd, "g", "alice", 1000);
    await declineCallWithChange(cmd, "g", "bob", call.id, 2000);
    assert.equal(everyoneDeclined((await readCall(cmd, "g", 2000))!, ["alice", "bob", "carol"]), false);
    await declineCallWithChange(cmd, "g", "carol", call.id, 2000);
    assert.equal(everyoneDeclined((await readCall(cmd, "g", 2000))!, ["alice", "bob", "carol"]), true);
    assert.equal(everyoneDeclined((await readCall(cmd, "g", 2000))!, []), false);
  });

  test("end reports cancelled when the caller stops a ringing call, ended when the last one leaves, nothing on repeat", async () => {
    const { endCallWithChange } = await import("@/lib/trip-call-store");
    const cmd = memoryCmd();
    const a = await startCall(cmd, "g", "alice", 1000);
    assert.equal((await endCallWithChange(cmd, "g", "alice", a.call.id, 2000)).over, "cancelled");
    assert.equal((await endCallWithChange(cmd, "g", "alice", a.call.id, 2000)).over, null);
    const b = await startCall(cmd, "h", "alice", 1000);
    await joinCall(cmd, "h", "alice", b.call.id, 1500);
    await joinCall(cmd, "h", "bob", b.call.id, 1600);
    // App 2.1.12 (NAT-069): the caller's hang-up ends the answered 2-person call for both.
    assert.equal((await endCallWithChange(cmd, "h", "alice", b.call.id, 2000)).over, "ended");
    assert.equal((await endCallWithChange(cmd, "h", "bob", b.call.id, 2100)).over, null);
  });

  test("the route sends call-over pushes through after() and answers decline with ok", () => {
    const route = readFileSync("lib/trip-call-route.ts", "utf8");
    assert.match(route, /notifyTripCallOverPush/);
    assert.match(route, /keepAlive\(send\);/);
    assert.match(route, /\{ after\(task\); \} catch \{ void task\(\); \}/);
    assert.match(route, /action === "decline"[\s\S]*return reply\(\{ ok: true, call: null \}\)/);
  });
});
