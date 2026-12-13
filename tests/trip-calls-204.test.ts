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
import { declineCall, endCall, joinCall, readCall, startCall, viewFor, type Cmd } from "@/lib/trip-call-store";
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
  test("HS256, signed with the secret, one room, microphone only", async () => {
    const cfg = liveKitConfig(CFG)!;
    const { token, expiresAt } = await mintLiveKitToken(cfg, { room: "wgi-g-1", identity: "m1", name: "Ana", nowSeconds: 1_800_000_000, ttlSeconds: 600 });
    const [h, p, s] = token.split(".");
    const expect = createHmac("sha256", CFG.LIVEKIT_API_SECRET).update(h + "." + p).digest("base64url");
    assert.equal(s, expect);
    const claims = JSON.parse(Buffer.from(p, "base64url").toString());
    assert.equal(claims.iss, "APIkey123");
    assert.equal(claims.sub, "m1");
    assert.equal(claims.video.room, "wgi-g-1");
    assert.deepEqual(claims.video.canPublishSources, ["microphone"]);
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
    await endCall(cmd, "g", "alice", a.call.id, now + 4);
    assert.ok(await readCall(cmd, "g", now + 5));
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
    assert.equal(await readCall(cmd, "g", 46_000), null);
    assert.equal(await joinCall(cmd, "g", "bob", call.id, 46_000), null);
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
