/**
 * Security follow-up: a trip's pushes only ever go to tokens registered on
 * that trip. Two trips share a member id and a phone, and a chat message and
 * a trip update on trip A must not reach any token that belongs only to trip B.
 */
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { generateKeyPairSync } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { redisServerAvailable, startLoopback, type Loopback } from "./helpers/upstash-loopback";

const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolveOriginal = loader._resolveFilename;
loader._resolveFilename = function (request: string, ...rest: unknown[]) {
  return request === "server-only" ? path.join(__dirname, "helpers", "empty-module.cjs") : resolveOriginal.call(this, request, ...rest);
};

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const SERVICE_ACCOUNT = JSON.stringify({
  type: "service_account", project_id: "white-glove-itineraries", private_key: privateKey,
  client_email: "push@white-glove-itineraries.iam.gserviceaccount.com", token_uri: "https://oauth2.googleapis.com/token",
});

type Call = { url: string; body: string };
function stubFetch() {
  const calls: Call[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), body: String(init?.body ?? "") };
    calls.push(call);
    if (call.url.includes("oauth2")) return new Response(JSON.stringify({ access_token: "ya29.stub", expires_in: 3600 }), { status: 200 });
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  return { fetcher, calls };
}

const available = redisServerAvailable();
let lb: Loopback;

describe("push tokens stay within their own trip", { skip: !available && "redis-server is not installed" }, () => {
  before(async () => {
    lb = await startLoopback();
    process.env.UPSTASH_REDIS_REST_URL = lb.url;
    process.env.UPSTASH_REDIS_REST_TOKEN = lb.token;
    process.env.FCM_SERVICE_ACCOUNT_JSON = SERVICE_ACCOUNT;
  });
  after(async () => { await lb?.stop?.(); });

  test("a chat message and an update on trip A never reach a token registered only on trip B", async () => {
    const notify = await import("../lib/fcm-notify");
    const { resetFcmCache } = await import("../lib/fcm");
    resetFcmCache();
    const settings = { enabled: true, types: { hotel: true, flight: true, checkin: true, chat: true, update: true, changes: true, daily: true, call: true } };
    const reg = (share: string) => ({ platform: "android" as const, locale: "en" as const, timeZone: "America/New_York", appVersion: "2.1.11", settings, share, updatedAt: Date.now() });
    // Trip A: sender and two others. Trip B: a member with the SAME member id as
    // one of trip A's, plus its own traveler. One phone is on both trips.
    await notify.registerPushToken("group-A", "sender", "token-a-sender-000000000000", reg("SHARE-A"));
    await notify.registerPushToken("group-A", "member-1", "token-a-member1-00000000000", reg("SHARE-A"));
    await notify.registerPushToken("group-A", "member-2", "token-a-member2-00000000000", reg("SHARE-A"));
    await notify.registerPushToken("group-A", "member-3", "token-both-trips-0000000000", reg("SHARE-A"));
    await notify.registerPushToken("group-B", "member-1", "token-b-member1-00000000000", reg("SHARE-B"));
    await notify.registerPushToken("group-B", "member-9", "token-b-member9-00000000000", reg("SHARE-B"));
    await notify.registerPushToken("group-B", "member-8", "token-both-trips-0000000000", reg("SHARE-B"));

    const targetsA = (await notify.pushTargets("group-A", "chat", { exceptMemberId: "sender" })).map((t) => t.token).sort();
    assert.deepEqual(targetsA, ["token-a-member1-00000000000", "token-a-member2-00000000000", "token-both-trips-0000000000"]);
    const targetsB = (await notify.pushTargets("group-B", "chat")).map((t) => t.token).sort();
    assert.deepEqual(targetsB, ["token-b-member1-00000000000", "token-b-member9-00000000000", "token-both-trips-0000000000"]);

    const sentTokens = (calls: Call[]) => calls.filter((c) => c.url.includes("fcm.googleapis.com")).map((c) => JSON.parse(c.body).message.token as string).sort();
    const onlyB = ["token-b-member1-00000000000", "token-b-member9-00000000000"];

    const chat = stubFetch();
    await notify.notifyTripChatPush({ group: "group-A", senderId: "sender", senderName: "Ana", shareId: "SHARE-A", message: { text: "Meet at the lobby" } }, chat.fetcher);
    const chatTokens = sentTokens(chat.calls);
    assert.deepEqual(chatTokens, ["token-a-member1-00000000000", "token-a-member2-00000000000", "token-both-trips-0000000000"]);
    for (const token of onlyB) assert.equal(chatTokens.includes(token), false, token + " belongs to trip B only");

    const update = stubFetch();
    await notify.notifyTripUpdatePush({ group: "group-A", shareId: "SHARE-A", title: "Rome", summary: "Day 2 changed" }, update.fetcher);
    const updateTokens = sentTokens(update.calls);
    assert.ok(updateTokens.length > 0, "trip A update reached trip A");
    for (const token of updateTokens) assert.equal(onlyB.includes(token), false, token + " belongs to trip B only");
    for (const token of updateTokens) assert.ok(token.startsWith("token-a-") || token === "token-both-trips-0000000000", token);
  });
});
