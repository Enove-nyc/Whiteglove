/**
 * Server push for app 2.1.11 (server-spec-push-2.1.11.md):
 * the service account secret under either name, the OAuth token cache
 * (isolate, then Upstash, signing only on a refresh, 5-minute expiry margin),
 * register answering sendingEnabled and sends, sender/preview on chat, update
 * and call pushes, the Android channel ids, no quiet hours, and the protected
 * validate_only credential check. FCM and Google's token endpoint are stubbed.
 */
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { after, before, describe, test } from "node:test";
import { NextRequest } from "next/server";
import { redisServerAvailable, startLoopback, type Loopback } from "./helpers/upstash-loopback";

const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolveOriginal = loader._resolveFilename;
loader._resolveFilename = function (request: string, ...rest: unknown[]) {
  return request === "server-only" ? path.join(__dirname, "helpers", "empty-module.cjs") : resolveOriginal.call(this, request, ...rest);
};

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const account = (project = "white-glove-itineraries") => JSON.stringify({
  type: "service_account", project_id: project, private_key: privateKey,
  client_email: "push@white-glove-itineraries.iam.gserviceaccount.com", token_uri: "https://oauth2.googleapis.com/token",
});

type Call = { url: string; body: string };
function stubFetch(answer: (call: Call) => Response) {
  const calls: Call[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), body: String(init?.body ?? "") };
    calls.push(call);
    return answer(call);
  }) as typeof fetch;
  return { fetcher, calls };
}
const tokenReply = (expiresIn = 3600) => new Response(JSON.stringify({ access_token: "ya29.stub-" + Math.random().toString(36).slice(2), expires_in: expiresIn }), { status: 200 });

const saved: Record<string, string | undefined> = {};
const ENV = ["FIREBASE_SERVICE_ACCOUNT_JSON", "FCM_SERVICE_ACCOUNT_JSON", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "CRON_SECRET"];
before(() => { for (const k of ENV) saved[k] = process.env[k]; });
after(() => { for (const k of ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });

function clearSecrets() {
  delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  delete process.env.FCM_SERVICE_ACCOUNT_JSON;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
}

describe("service account secret", () => {
  test("reads FIREBASE_SERVICE_ACCOUNT_JSON, then FCM_SERVICE_ACCOUNT_JSON; valid only for the right project and a PEM key", async () => {
    const fcm = await import("@/lib/fcm");
    clearSecrets(); fcm.resetFcmCache();
    assert.equal(fcm.fcmConfigured(), false);
    process.env.FCM_SERVICE_ACCOUNT_JSON = account(); fcm.resetFcmCache();
    assert.equal(fcm.fcmConfigured(), true, "legacy name alone");
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = account(); fcm.resetFcmCache();
    assert.equal(fcm.fcmConfigured(), true, "both names");
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = "{not json"; fcm.resetFcmCache();
    assert.equal(fcm.fcmConfigured(), false, "a broken primary name is not valid");
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = account("some-other-project"); fcm.resetFcmCache();
    assert.equal(fcm.fcmConfigured(), false, "wrong project");
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: "a@b", project_id: "white-glove-itineraries", private_key: "nope" }); fcm.resetFcmCache();
    assert.equal(fcm.fcmConfigured(), false, "no PEM key");
    clearSecrets(); fcm.resetFcmCache();
  });
});

describe("OAuth token cache", () => {
  test("signs once, then serves the isolate cache without signing again", async () => {
    const fcm = await import("@/lib/fcm");
    clearSecrets(); process.env.FCM_SERVICE_ACCOUNT_JSON = account(); fcm.resetFcmCache();
    const { fetcher, calls } = stubFetch(() => tokenReply());
    const a = await fcm.fcmAccessToken(fetcher);
    const b = await fcm.fcmAccessToken(fetcher);
    const c = await fcm.fcmAccessToken(fetcher);
    assert.ok(a && a === b && b === c);
    assert.equal(calls.length, 1, "one token exchange");
    assert.equal(fcm.fcmSignCount, 1, "one RS256 signature");
  });

  test("concurrent sends share one refresh", async () => {
    const fcm = await import("@/lib/fcm");
    fcm.resetFcmCache();
    const { fetcher, calls } = stubFetch(() => tokenReply());
    const all = await Promise.all([1, 2, 3, 4].map(() => fcm.fcmAccessToken(fetcher)));
    assert.equal(new Set(all).size, 1);
    assert.equal(calls.length, 1);
    assert.equal(fcm.fcmSignCount, 1);
  });

  test("refreshes inside the 5-minute expiry margin", async () => {
    const fcm = await import("@/lib/fcm");
    fcm.resetFcmCache();
    // A token that lives 4 minutes is already inside the margin: never reused.
    const short = stubFetch(() => tokenReply(240));
    await fcm.fcmAccessToken(short.fetcher);
    await fcm.fcmAccessToken(short.fetcher);
    assert.equal(short.calls.length, 2);
    assert.equal(fcm.fcmSignCount, 2);
    assert.equal(fcm.TOKEN_EXPIRY_MARGIN_MS, 5 * 60_000);
  });

  test("a cold isolate reuses the token kept in Upstash, without signing", { skip: !redisServerAvailable() }, async () => {
    const fcm = await import("@/lib/fcm");
    const loop: Loopback = await startLoopback();
    try {
      fcm.resetFcmCache();
      process.env.UPSTASH_REDIS_REST_URL = loop.url;
      process.env.UPSTASH_REDIS_REST_TOKEN = loop.token;
      const first = stubFetch(() => tokenReply());
      const a = await fcm.fcmAccessToken(first.fetcher);
      assert.equal(fcm.fcmSignCount, 1);
      fcm.forgetIsolateFcmToken();
      const second = stubFetch(() => tokenReply());
      const b = await fcm.fcmAccessToken(second.fetcher);
      assert.equal(b, a, "same token from Upstash");
      assert.equal(second.calls.length, 0, "no token exchange");
      assert.equal(fcm.fcmSignCount, 1, "no new signature");
      await fcm.forgetFcmAccessToken();
      fcm.forgetIsolateFcmToken();
      const third = stubFetch(() => tokenReply());
      await fcm.fcmAccessToken(third.fetcher);
      assert.equal(third.calls.length, 1, "after forgetting, a refresh");
      assert.equal(fcm.fcmSignCount, 2);
    } finally {
      await loop.stop();
      delete process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.UPSTASH_REDIS_REST_TOKEN;
    }
  });
});

describe("credential check (validate_only)", () => {
  test("auth is good when FCM rejects only the made-up device token; nothing is delivered", async () => {
    const fcm = await import("@/lib/fcm");
    clearSecrets(); process.env.FIREBASE_SERVICE_ACCOUNT_JSON = account(); fcm.resetFcmCache();
    const { fetcher, calls } = stubFetch((c) => c.url.includes("oauth2") ? tokenReply()
      : new Response('{"error":{"status":"INVALID_ARGUMENT","message":"The registration token is not a valid FCM registration token"}}', { status: 400 }));
    const r = await fcm.checkFcmAuth(fetcher);
    assert.equal(r.authOk, true);
    assert.equal(r.fcmStatus, 400);
    const send = JSON.parse(calls[1].body);
    assert.equal(send.validate_only, true);
    assert.equal(send.message.token, "wgi-validate-only-not-a-device");
  });

  test("401 from FCM means auth is not good; no secret means not configured", async () => {
    const fcm = await import("@/lib/fcm");
    fcm.resetFcmCache();
    const bad = stubFetch((c) => c.url.includes("oauth2") ? tokenReply() : new Response("{}", { status: 401 }));
    assert.equal((await fcm.checkFcmAuth(bad.fetcher)).authOk, false);
    clearSecrets(); fcm.resetFcmCache();
    const none = stubFetch(() => tokenReply());
    assert.equal((await fcm.checkFcmAuth(none.fetcher)).configured, false);
    assert.equal(none.calls.length, 0);
  });

  test("the check route fails closed and needs the cron secret", async () => {
    const { GET } = await import("@/app/api/cron/push-check/route");
    delete process.env.CRON_SECRET;
    assert.equal((await GET(new NextRequest("https://www.whitegloveitineraries.com/api/cron/push-check"))).status, 503);
    process.env.CRON_SECRET = "cron-test-secret";
    assert.equal((await GET(new NextRequest("https://www.whitegloveitineraries.com/api/cron/push-check"))).status, 401);
    assert.equal((await GET(new NextRequest("https://www.whitegloveitineraries.com/api/cron/push-check", { headers: { authorization: "Bearer wrong" } }))).status, 401);
    clearSecrets();
    const r = await GET(new NextRequest("https://www.whitegloveitineraries.com/api/cron/push-check", { headers: { authorization: "Bearer cron-test-secret" } }));
    assert.equal(r.status, 503);
    assert.deepEqual(await r.json(), { configured: false, tokenOk: false, refreshed: false, fcmStatus: null, authOk: false, signs: 0 });
    delete process.env.CRON_SECRET;
  });
});

describe("payloads for app 2.1.11", () => {
  test("call pushes carry sender and preview beside the older fields", async () => {
    const n = await import("@/lib/fcm-notify");
    const reg = (versionCode: number | null) => ({ platform: "android", locale: "en", timeZone: "UTC", appVersion: "", versionCode, settings: { enabled: true, types: {} }, share: "SHARESHARE12", updatedAt: Date.now() }) as never;
    const input = { shareId: "SHARESHARE12", callerName: "Ana", callId: "c1", expiresAt: new Date(0).toISOString() };
    const newer = n.callRingData(reg(131), input);
    assert.equal(newer.sender, "Ana");
    assert.equal(newer.preview, "Trip voice call");
    assert.equal(newer.channelId, "wgi-calls");
    assert.equal("title" in newer, false, "vc113+ stays without a title");
    const older = n.callRingData(reg(null), input);
    assert.equal(older.sender, "Ana");
    assert.equal(older.preview, "Trip voice call");
    assert.equal(older.title, "Ana");
  });

  test("register lists the sends", async () => {
    const { SERVER_PUSH_SENDS } = await import("@/app/api/push/register/route");
    assert.deepEqual([...SERVER_PUSH_SENDS], ["chat", "update", "call"]);
  });

  test("chat and update pushes add sender and preview and keep the older keys and channel ids", () => {
    const src = readFileSync(path.join(__dirname, "..", "lib", "fcm-notify.ts"), "utf8");
    assert.match(src, /sender: clipPushText\(input\.senderName \|\| "Trip chat", 120\), preview: previewText\(text, 300\)/);
    assert.match(src, /channelId: "wgi-trip", sender: clipPushText\(input\.title, 120\), preview: previewText\(input\.summary, 300\)/);
    assert.match(src, /channelId: "wgi-chat"/);
  });
});

describe("no quiet hours", () => {
  test("no quiet-hours logic in the push code or routes", () => {
    const root = path.join(__dirname, "..");
    const files = ["lib/fcm.ts", "lib/fcm-notify.ts", "lib/trip-group-post.ts", "lib/trip-call-route.ts", "app/api/push/register/route.ts", "app/api/push/unregister/route.ts"];
    for (const f of files) {
      const src = readFileSync(path.join(root, f), "utf8");
      const code = src.split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n");
      assert.doesNotMatch(code, /quietHours|quiet_hours|isQuiet|QUIET_/, f);
    }
    assert.ok(readdirSync(path.join(root, "app", "api", "push")).length >= 2);
    assert.ok(statSync(path.join(root, "lib", "fcm.ts")).isFile());
  });
});
