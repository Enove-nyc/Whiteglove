/**
 * App 2.0.3 server side: trip-group photos and voice notes, members-only
 * media, clientMessageId de-duplication, FCM push (registration, filtering,
 * the WebCrypto OAuth JWT, data-only sends, dead-token cleanup) and the
 * two-step data deletion route.
 *
 * The integration half runs against a real redis-server behind the
 * Upstash-shaped loopback (skipped when redis-server is missing) and a disk
 * media store in a temp dir. FCM and Google's token endpoint are stubbed
 * fetches: nothing here leaves the machine.
 */
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { generateKeyPairSync, pbkdf2Sync, createVerify } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { after, before, describe, test } from "node:test";
import { NextRequest } from "next/server";
import { redisServerAvailable, startLoopback, type Loopback } from "./helpers/upstash-loopback";
import {
  chatMediaUrl, decodedBase64Size, readClientMessageId, readDurationMs, splitChatDataUrl, tripChatMediaKind,
} from "@/lib/chat-media";
import { callDefaultedOff, readRegistration, readVersionCode, wantsPush } from "@/lib/fcm-notify";
import { fcmAccessToken, resetFcmCache, sendFcmMessage, signServiceJwt } from "@/lib/fcm";
import { edgeCacheDecision } from "@/lib/edge-page-cache";

const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolveOriginal = loader._resolveFilename;
loader._resolveFilename = function (request: string, ...rest: unknown[]) {
  return request === "server-only" ? path.join(__dirname, "helpers", "empty-module.cjs") : resolveOriginal.call(this, request, ...rest);
};

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
const SERVICE_ACCOUNT = JSON.stringify({
  type: "service_account", project_id: "white-glove-itineraries", private_key: privateKey,
  client_email: "push@white-glove-itineraries.iam.gserviceaccount.com", token_uri: "https://oauth2.googleapis.com/token",
});

type Call = { url: string; body: string; headers: Record<string, string> };
function stubFetch(answer: (call: Call) => Response) {
  const calls: Call[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), body: String(init?.body ?? ""), headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>)) };
    calls.push(call);
    return answer(call);
  }) as typeof fetch;
  return { fetcher, calls };
}
const tokenReply = () => new Response(JSON.stringify({ access_token: "ya29.test-access", expires_in: 3600 }), { status: 200 });

/* ---- pure pieces ------------------------------------------------------------ */

test("data URLs are split without a regex scan, and sizes are DECODED bytes", () => {
  assert.deepEqual(splitChatDataUrl("data:audio/webm;codecs=opus;base64,AAAA"), { contentType: "audio/webm", base64: "AAAA" });
  assert.equal(splitChatDataUrl("data:IMAGE/JPEG;base64,AAAA")?.contentType, "image/jpeg");
  assert.equal(splitChatDataUrl("https://x/y.png"), null);
  assert.equal(splitChatDataUrl("data:;base64,AAAA"), null);
  assert.equal(splitChatDataUrl("data:image/png;base64,"), null);
  assert.equal(decodedBase64Size(Buffer.alloc(10).toString("base64")), 10);
  assert.equal(decodedBase64Size(Buffer.alloc(11).toString("base64")), 11);
  assert.equal(decodedBase64Size(Buffer.alloc(12).toString("base64")), 12);
});

test("trip chat accepts jpeg/png/webp up to 2 MB and four audio types up to 2 MB; aac and x-m4a are mp4", () => {
  for (const t of ["image/jpeg", "image/png", "image/webp"]) assert.equal(tripChatMediaKind(t)?.kind, "image");
  assert.equal(tripChatMediaKind("image/gif"), null);
  for (const t of ["audio/mp4", "audio/webm", "audio/mpeg", "audio/ogg"]) assert.equal(tripChatMediaKind(t)?.kind, "audio");
  assert.deepEqual(tripChatMediaKind("audio/aac"), { kind: "audio", contentType: "audio/mp4", limit: 2 * 1024 * 1024 });
  assert.equal(tripChatMediaKind("audio/x-m4a")?.contentType, "audio/mp4");
  assert.equal(tripChatMediaKind("image/jpeg")?.limit, 2 * 1024 * 1024);
  assert.equal(tripChatMediaKind("video/mp4"), null);
  assert.equal(readDurationMs(14000.4), 14000);
  assert.equal(readDurationMs(120001), 120000);
  assert.equal(readDurationMs(-5), undefined);
  assert.equal(readDurationMs(0), undefined);
  assert.equal(readDurationMs("14000"), 14000);
  assert.equal(readDurationMs("abc"), undefined);
  assert.equal(readClientMessageId("local-1a2b3c"), "local-1a2b3c");
  assert.equal(readClientMessageId("x"), undefined);
  assert.equal(readClientMessageId("bad id with spaces"), undefined);
  assert.equal(chatMediaUrl("m-1-ab", "SHARE123456789"), "/api/media?id=m-1-ab&share=SHARE123456789");
});

test("the edge page cache never stores /api/media", () => {
  const at = (url: string) => edgeCacheDecision(new Request(url, { headers: { accept: "text/html" } }), "v1");
  assert.equal(at("https://www.whitegloveitineraries.com/api/media?id=m-1-ab&share=x").eligible, false);
  assert.equal(at("https://www.whitegloveitineraries.com/api/media").eligible, false);
  assert.equal(at("https://www.whitegloveitineraries.com/api/media").reason, "path");
});

test("a registration keeps settings; daily is off unless asked for; junk is refused", () => {
  const parsed = readRegistration({ token: "f".repeat(40), platform: "android", locale: "he", timeZone: "Asia/Jerusalem", appVersion: "2.0.3",
    settings: { enabled: true, types: { chat: true, update: false } } }, "SHARE", 1);
  assert.ok(parsed);
  assert.equal(parsed.registration.locale, "he");
  assert.equal(parsed.registration.settings.types.update, false);
  assert.equal(parsed.registration.settings.types.flight, true);
  assert.equal(parsed.registration.settings.types.daily, false);
  assert.equal(wantsPush(parsed.registration, "update"), false);
  assert.equal(readRegistration({ token: "short" }, "S"), null);
  assert.equal(readRegistration({ token: "f".repeat(40), timeZone: "Mars/Olympus" }, "S")?.registration.timeZone, "UTC");
  const off = readRegistration({ token: "f".repeat(40), settings: { enabled: false } }, "S")!;
  assert.equal(wantsPush(off.registration, "chat"), false);
});

test("the OAuth JWT is RS256-signed with WebCrypto and verifies with the service account's key", async () => {
  const account = JSON.parse(SERVICE_ACCOUNT);
  const jwt = await signServiceJwt(account, 1_800_000_000);
  const [h, c, s] = jwt.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url").toString()), { alg: "RS256", typ: "JWT" });
  const claims = JSON.parse(Buffer.from(c, "base64url").toString());
  assert.equal(claims.scope, "https://www.googleapis.com/auth/firebase.messaging");
  assert.equal(claims.aud, "https://oauth2.googleapis.com/token");
  assert.equal(claims.exp - claims.iat, 3600);
  const verify = createVerify("RSA-SHA256"); verify.update(`${h}.${c}`);
  assert.equal(verify.verify(publicKey, Buffer.from(s, "base64url")), true);
});

test("the access token is exchanged once and cached; sends are data-only and classify dead tokens", async () => {
  process.env.FCM_SERVICE_ACCOUNT_JSON = SERVICE_ACCOUNT;
  resetFcmCache();
  try {
    const { fetcher, calls } = stubFetch((call) => call.url.includes("oauth2") ? tokenReply() : new Response("{}", { status: 200 }));
    assert.equal(await fcmAccessToken(fetcher), "ya29.test-access");
    assert.equal(await fcmAccessToken(fetcher), "ya29.test-access");
    assert.equal(calls.length, 1);
    assert.match(calls[0].body, /grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=/);
    assert.equal(await sendFcmMessage("tok-1", { type: "chat", trip: "S", route: "chat", title: "A", text: "B", rowId: "" }, "chat-S", "ya29.test-access", fetcher), "sent");
    const sent = JSON.parse(calls[1].body);
    assert.equal(calls[1].url, "https://fcm.googleapis.com/v1/projects/white-glove-itineraries/messages:send");
    assert.equal(sent.message.notification, undefined);
    assert.deepEqual(sent.message.android, { priority: "HIGH", ttl: "86400s", collapse_key: "chat-S" });
    const answer = (status: number, body: string) => stubFetch(() => new Response(body, { status })).fetcher;
    assert.equal(await sendFcmMessage("t", {}, "k", "a", answer(404, '{"error":{"status":"NOT_FOUND","details":[{"errorCode":"UNREGISTERED"}]}}')), "invalid");
    assert.equal(await sendFcmMessage("t", {}, "k", "a", answer(400, '{"error":{"status":"INVALID_ARGUMENT","message":"The registration token is not a valid FCM registration token"}}')), "invalid");
    assert.equal(await sendFcmMessage("t", {}, "k", "a", answer(400, '{"error":{"status":"INVALID_ARGUMENT","message":"Invalid JSON payload received. Unknown name \\"foo\\""}}')), "failed");
    assert.equal(await sendFcmMessage("t", {}, "k", "a", answer(503, "")), "failed");
  } finally {
    delete process.env.FCM_SERVICE_ACCOUNT_JSON;
    resetFcmCache();
  }
});

test("voice notes are accepted on R2 (Cloudflare), not only on a disk", async () => {
  const { audioUploadsAvailable, videoUploadsAvailable } = await import("@/lib/media");
  const before = process.env.MEDIA_STORE; const dir = process.env.MEDIA_DIR;
  process.env.MEDIA_STORE = "r2"; process.env.MEDIA_DIR = "/nonexistent-root/media";
  try {
    assert.equal(audioUploadsAvailable(), true);
    assert.equal(videoUploadsAvailable(), false);
  } finally {
    if (before === undefined) delete process.env.MEDIA_STORE; else process.env.MEDIA_STORE = before;
    if (dir === undefined) delete process.env.MEDIA_DIR; else process.env.MEDIA_DIR = dir;
  }
});

test("both chats store media private to their conversation, and the web passes ?share=", async () => {
  const { readFileSync } = await import("node:fs");
  const companion = readFileSync("app/api/companion/chat/route.ts", "utf8");
  assert.match(companion, /putChatMedia\(contentType, decoded, \{ kind: "companion", chatKey: who\.chatKey \}\)/);
  const group = readFileSync("app/api/trip-group/route.ts", "utf8");
  assert.match(group, /putChatMedia\(policy\.contentType, bytes, \{ kind: "trip-group", group \}\)/);
  const app = readFileSync("components/companion/CompanionApp.tsx", "utf8");
  assert.doesNotMatch(app, /\/api\/media\?id=/);
  assert.match(app, /chatMediaUrl\(m\.mediaId, chat\.shareId\)/);
  const ui = readFileSync("components/companion/TripChatMedia.tsx", "utf8");
  const copy = readFileSync("lib/trip-page-copy.ts", "utf8");
  for (const label of ["Take a photo", "Choose a photo", "Record a voice note", "Stop recording", "Couldn’t load this. Tap to try again."]) assert.ok(copy.includes(label), label);
  for (const key of ["t.camera", "t.takePhoto", "t.choosePhoto", "t.mic", "t.stopRecording", "t.loadFail"]) assert.ok(ui.includes(key), key);
  assert.doesNotMatch(ui, /Attach photo|🎙/);
  assert.match(ui, /capture="environment"/);
  assert.match(ui, /"X-WGI-Client-Message-Id": target\.clientMessageId/);
  assert.match(ui, /fetch\("\/api\/trip-group\/media"/);
  assert.doesNotMatch(ui, /readAsDataURL/);
  const chatUi = readFileSync("components/companion/TripGroupChat.tsx", "utf8");
  assert.equal(chatUi.match(/<TripChatMediaComposer /g)?.length, 2);
  assert.equal(chatUi.match(/<TripChatMessageBody /g)?.length, 2);
});

/* ---- end to end against redis ------------------------------------------------ */

const available = redisServerAvailable();
const OWNER = "org@example.com";
const DINA = "dina@example.com";
const TRIP_SHARE = "TRIPSHAREaaaa1111";
const TRIP2_SHARE = "TRIPTWObbbb2222";
const DINA_DOOR = "DINADOORcccc3333dddd";
const PASSWORD = "Correct-horse-9";
let lb: Loopback;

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
      itinerary: itinerary("Rome", [{ id: "t1", name: "Dina Cohen", email: DINA, hasOwnAccess: true }, { id: "t2", name: "Moshe Cohen" }]) },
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
function req(url: string, init: { body?: unknown; bearer?: string; raw?: string } = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": `10.1.0.${Math.floor(Math.random() * 250)}` };
  const body = init.raw ?? (init.body === undefined ? undefined : JSON.stringify(init.body));
  if (body !== undefined) headers["content-type"] = "application/json";
  if (init.bearer) headers.authorization = `Bearer ${init.bearer}`;
  return new NextRequest(new URL(url, "https://whitegloveitineraries.com"), { method: body === undefined ? "GET" : "POST", headers, body });
}
function upload(bytes: Uint8Array, type: string, extra: Record<string, string>, bearer?: string) {
  const headers: Record<string, string> = { "x-forwarded-for": `10.2.0.${Math.floor(Math.random() * 250)}`, "content-type": type, "content-length": String(bytes.length), ...extra };
  if (bearer) headers.authorization = `Bearer ${bearer}`;
  return new NextRequest(new URL("/api/trip-group/media", "https://whitegloveitineraries.com"), { method: "POST", headers, body: bytes as Uint8Array<ArrayBuffer> });
}
const ok = <T,>(o: { ok: boolean; value?: T; status?: number; error?: string }): T => { assert.equal(o.ok, true, `expected ok, got ${o.status} ${o.error}`); return o.value as T; };
const JPEG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]).toString("base64")}`;
const M4A = `data:audio/x-m4a;base64,${Buffer.from("....ftypM4A fake voice").toString("base64")}`;

describe("trip chat media, push and deletion", { skip: !available && "redis-server is not installed" }, () => {
  type L = typeof import("../lib/traveler-identity");
  let I: L;
  let moshe: { accessToken: string; participant: { id: string } };
  let dina: { accessToken: string; participant: { id: string } };
  let sara: { accessToken: string; participant: { id: string } };
  let chat: typeof import("../app/api/trip-group/route");
  let media: typeof import("../app/api/media/route");

  before(async () => {
    lb = await startLoopback();
    process.env.UPSTASH_REDIS_REST_URL = lb.url;
    process.env.UPSTASH_REDIS_REST_TOKEN = lb.token;
    process.env.WGI_IDENTITY_SECRET = "test-identity-secret-0123456789abcdef";
    process.env.WHITE_GLOVE_SESSION_SECRET = "test-session-secret-0123456789abcdef";
    process.env.WGI_TRAVELER_CODES = "1";
    process.env.MEDIA_DIR = path.join(mkdtempSync(path.join(tmpdir(), "wg-chat-media-")), "media");
    await seed();
    I = await import("../lib/traveler-identity");
    chat = await import("../app/api/trip-group/route");
    media = await import("../app/api/media/route");
    const m = await I.issuePersonalCode(OWNER, "trip1", "t2");
    moshe = ok(await I.redeemForNative(TRIP_SHARE, m!.code));
    dina = ok(await I.loginForNative(DINA, PASSWORD, null));
    const s = await I.issuePersonalCode(OWNER, "trip2", "p1");
    sara = ok(await I.redeemForNative(TRIP2_SHARE, s!.code));
  });
  after(async () => { await lb?.stop(); });

  let photoId = "";
  let voiceId = "";

  test("a photo posts via Bearer; a retried clientMessageId never posts twice", async () => {
    const body = { code: TRIP_SHARE, action: "send", channel: "general", dataUrl: JPEG, text: "", clientMessageId: "cm-photo-0001" };
    const first = await chat.POST(req("/api/trip-group", { body, bearer: moshe.accessToken }));
    assert.equal(first.status, 200);
    const j1 = await first.json();
    const mine = j1.messages.filter((m: { memberId: string }) => m.memberId === moshe.participant.id);
    const last = j1.messages.at(-1);
    assert.equal(last.kind, "image");
    assert.match(last.mediaId, /^m-/);
    assert.equal(last.text, "");
    assert.ok(j1.member && j1.names);
    photoId = last.mediaId;
    const again = await chat.POST(req("/api/trip-group", { body, bearer: moshe.accessToken }));
    assert.equal(again.status, 200);
    const j2 = await again.json();
    assert.equal(j2.duplicate, true);
    assert.equal(j2.messageId, last.id);
    assert.equal(j2.messages.filter((m: { memberId: string }) => m.memberId === moshe.participant.id).length, mine.length);
  });

  test("a voice note is a raw upload: durationMs clamped, x-m4a stored as audio/mp4, a repeat posts once", async () => {
    const raw = await import("../app/api/trip-group/media/route");
    const bytes = new Uint8Array(Buffer.from("....ftypM4A fake voice"));
    const headers = { "x-wgi-trip": TRIP_SHARE, "x-wgi-client-message-id": "cm-voice-0001", "x-wgi-duration-ms": "999999" };
    const res = await raw.POST(upload(bytes, "audio/x-m4a", headers, moshe.accessToken));
    assert.equal(res.status, 200);
    const body = await res.json();
    const last = body.messages.at(-1);
    assert.equal(last.kind, "audio"); assert.equal(last.durationMs, 120000); assert.equal(last.text, "");
    assert.ok(body.member && body.names);
    voiceId = last.mediaId;
    const again = await raw.POST(upload(bytes, "audio/x-m4a", headers, moshe.accessToken));
    const aj = await again.json();
    assert.equal(aj.duplicate, true); assert.equal(aj.messageId, last.id);
    assert.equal(aj.messages.filter((m: { kind?: string }) => m.kind === "audio").length, 1);
    const file = await media.GET(req(`/api/media?id=${voiceId}&share=${TRIP_SHARE}`, { bearer: dina.accessToken }));
    assert.equal(file.status, 200);
    assert.equal(file.headers.get("content-type"), "audio/mp4");
    assert.equal(Buffer.from(await file.arrayBuffer()).toString(), "....ftypM4A fake voice");
    // Refused from the headers alone.
    const big = await raw.POST(upload(new Uint8Array(2 * 1024 * 1024 + 1), "audio/mp4", { "x-wgi-trip": TRIP_SHARE }, moshe.accessToken));
    assert.equal(big.status, 413); assert.equal((await big.json()).code, "media_too_large");
    const gif = await raw.POST(upload(new Uint8Array(4), "image/gif", { "x-wgi-trip": TRIP_SHARE }, moshe.accessToken));
    assert.equal(gif.status, 400); assert.equal((await gif.json()).code, "media_type");
    const nobody = await raw.POST(upload(bytes, "audio/mp4", { "x-wgi-trip": TRIP_SHARE }));
    assert.equal(nobody.status, 401);
    // Voice notes are never accepted as base64 JSON.
    const json = await chat.POST(req("/api/trip-group", { body: { code: TRIP_SHARE, action: "send", dataUrl: M4A }, bearer: moshe.accessToken }));
    assert.equal(json.status, 400); assert.equal((await json.json()).code, "media_type");
  });

  test("a photo can be a raw upload too, with a caption", async () => {
    const raw = await import("../app/api/trip-group/media/route");
    const res = await raw.POST(upload(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), "image/jpeg", { "x-wgi-trip": TRIP_SHARE, "x-wgi-caption": encodeURIComponent("Café ☕") }, moshe.accessToken));
    assert.equal(res.status, 200);
    const last = (await res.json()).messages.at(-1);
    assert.equal(last.kind, "image"); assert.equal(last.text, "Café ☕"); assert.equal(last.durationMs, undefined);
  });

  test("media errors carry machine codes", async () => {
    const send = (dataUrl: string) => chat.POST(req("/api/trip-group", { body: { code: TRIP_SHARE, action: "send", dataUrl }, bearer: moshe.accessToken }));
    const gif = await send(`data:image/gif;base64,${Buffer.from("GIF89a").toString("base64")}`);
    assert.equal(gif.status, 400); assert.equal((await gif.json()).code, "media_type");
    const big = await send(`data:image/jpeg;base64,${Buffer.alloc(2 * 1024 * 1024 + 10).toString("base64")}`);
    assert.equal(big.status, 413); assert.equal((await big.json()).code, "media_too_large");
    const text = await chat.POST(req("/api/trip-group", { body: { code: TRIP_SHARE, action: "send", text: "x".repeat(2001) }, bearer: moshe.accessToken }));
    assert.equal(text.status, 400);
  });

  test("chat media is members-only and never cached; public media stays public", async () => {
    const asDina = await media.GET(req(`/api/media?id=${photoId}&share=${DINA_DOOR}`, { bearer: dina.accessToken }));
    assert.equal(asDina.status, 200);
    assert.equal(asDina.headers.get("cache-control"), "private, no-store");
    assert.equal(asDina.headers.get("content-type"), "image/jpeg");
    const outsiderOwnTrip = await media.GET(req(`/api/media?id=${photoId}&share=${TRIP2_SHARE}`, { bearer: sara.accessToken }));
    assert.equal(outsiderOwnTrip.status, 403);
    const outsiderThisTrip = await media.GET(req(`/api/media?id=${photoId}&share=${TRIP_SHARE}`, { bearer: sara.accessToken }));
    assert.equal(outsiderThisTrip.status, 403);
    const nobody = await media.GET(req(`/api/media?id=${photoId}&share=${TRIP_SHARE}`));
    assert.equal(nobody.status, 401);
    const noShare = await media.GET(req(`/api/media?id=${photoId}`));
    assert.equal(noShare.status, 401);
    assert.equal(noShare.headers.get("cache-control"), "private, no-store");
    const { putMedia } = await import("../lib/media");
    const advert = await putMedia("image/png", Buffer.from("png").toString("base64"));
    const pub = await media.GET(req(`/api/media?id=${advert}`));
    assert.equal(pub.status, 200);
    assert.match(pub.headers.get("cache-control") ?? "", /public/);
  });

  test("push: register, data-only chat send to everyone but the sender, dead tokens dropped everywhere", async () => {
    const register = await import("../app/api/push/register/route");
    const unregister = await import("../app/api/push/unregister/route");
    const settings = { enabled: true, types: { chat: true, update: true } };
    const reg = (bearer: string, token: string, extra: Record<string, unknown> = {}) =>
      register.POST(req("/api/push/register", { body: { token, platform: "android", locale: "en", timeZone: "America/New_York", appVersion: "2.0.3", settings, ...extra }, bearer }));
    assert.equal((await reg(dina.accessToken, "dina-token-aaaaaaaaaaaaaaaaaaaa")).status, 200);
    assert.equal((await reg(dina.accessToken, "dina-dead-token-bbbbbbbbbbbbbbbbbb")).status, 200);
    assert.equal((await reg(moshe.accessToken, "moshe-token-cccccccccccccccccccc")).status, 200);
    assert.equal((await reg(moshe.accessToken, "dina-token-aaaaaaaaaaaaaaaaaaaa")).status, 200); // same phone, both signed in
    assert.equal((await reg("not-a-token", "x".repeat(30))).status, 401);
    const { notifyTripChatPush } = await import("../lib/fcm-notify");
    process.env.FCM_SERVICE_ACCOUNT_JSON = SERVICE_ACCOUNT;
    resetFcmCache();
    try {
      const { fetcher, calls } = stubFetch((call) => {
        if (call.url.includes("oauth2")) return tokenReply();
        return call.body.includes("dina-dead-token") ? new Response('{"error":{"details":[{"errorCode":"UNREGISTERED"}]}}', { status: 404 }) : new Response("{}", { status: 200 });
      });
      const group = await I.tripGroup(OWNER, "trip1");
      const out = await notifyTripChatPush({ group, senderId: moshe.participant.id, senderName: "Moshe Cohen", shareId: TRIP_SHARE, channel: "hotels", message: { text: "", kind: "audio" } }, fetcher);
      const sends = calls.filter((c) => c.url.includes("fcm.googleapis.com"));
      // Dina's shared phone is also Moshe's: skipped. Only her dead token was tried, and dropped.
      assert.equal(sends.length, 1);
      assert.deepEqual(out, { sent: 0, dropped: 1, failed: 0 });
      const data = JSON.parse(sends[0].body).message.data;
      assert.deepEqual(Object.keys(data).sort(), ["channel", "channelId", "message", "preview", "route", "rowId", "sender", "tag", "text", "title", "trip", "type"]);
      assert.equal(data.message, data.text);
      assert.equal(data.channelId, "wgi-chat");
      assert.equal(data.tag, "chat-" + data.trip + "-hotels"); // no message id in this call: stable per trip and chat channel
      assert.equal(data.channel, "hotels");
      assert.equal(data.text, "Voice note");
      assert.equal(data.type, "chat");
      const dinaReg = await lb.raw(["HKEYS", `white-glove:fcm:reg:${group}:${dina.participant.id}`]) as string[];
      assert.deepEqual(dinaReg, ["dina-token-aaaaaaaaaaaaaaaaaaaa"]);
      const un = await unregister.POST(req("/api/push/unregister", { body: { token: "never-registered-token-zzzzzz" }, bearer: dina.accessToken }));
      assert.equal(un.status, 200); assert.deepEqual(await un.json(), { ok: true, sendingEnabled: true }); // the FCM test account is set above
    } finally {
      delete process.env.FCM_SERVICE_ACCOUNT_JSON;
      resetFcmCache();
    }
  });

  test("push payloads carry message, channelId and a stable tag for chat, trip updates and calls", async () => {
    const register = await import("../app/api/push/register/route");
    const settings = { enabled: true, types: { chat: true, update: true, call: true } };
    const reg = (bearer: string, token: string) =>
      register.POST(req("/api/push/register", { body: { token, platform: "android", locale: "en", timeZone: "UTC", appVersion: "2.0.5", settings }, bearer }));
    assert.equal((await reg(sara.accessToken, "sara-payload-token-eeeeeeeeeeeeee")).status, 200);
    const { notifyTripChatPush, notifyTripUpdatePush, notifyTripCallPush } = await import("../lib/fcm-notify");
    process.env.FCM_SERVICE_ACCOUNT_JSON = SERVICE_ACCOUNT;
    resetFcmCache();
    try {
      const { fetcher, calls } = stubFetch((call) => call.url.includes("oauth2") ? tokenReply() : new Response("{}", { status: 200 }));
      const sent = () => calls.filter((c) => c.url.includes("fcm.googleapis.com")).map((c) => JSON.parse(c.body).message.data as Record<string, string>);
      const group = await I.tripGroup(OWNER, "trip2");
      await notifyTripChatPush({ group, senderId: "someone-else", senderName: "Ana", shareId: TRIP2_SHARE, message: { id: "msg-123", text: "See you at the pier" } }, fetcher);
      await notifyTripChatPush({ group, senderId: "someone-else", senderName: "Ana", shareId: TRIP2_SHARE, message: { id: "msg-123", text: "See you at the pier" } }, fetcher);
      await notifyTripUpdatePush({ group, shareId: TRIP2_SHARE, title: "Lake trip", summary: "Day 2 moved to the gardens" }, fetcher);
      await notifyTripCallPush({ group, callerId: "someone-else", callerName: "Ana", shareId: TRIP2_SHARE, callId: "call-789", expiresAt: new Date(Date.now() + 60_000).toISOString() }, fetcher);
      const [chat1, chat2, update, call] = sent();
      assert.equal(sent().length, 4);
      for (const d of [chat1, update, call]) { assert.equal(d.message, d.text); assert.ok(d.title); }
      assert.equal(chat1.channelId, "wgi-chat");
      assert.equal(chat1.tag, "chat-msg-123");
      assert.equal(chat2.tag, chat1.tag); // a repeat send carries the same tag, so it replaces rather than stacks
      assert.equal(update.type, "update");
      assert.equal(update.channelId, "wgi-trip");
      assert.equal(update.tag, "update-" + TRIP2_SHARE);
      assert.equal(call.type, "call");
      assert.equal(call.channelId, "wgi-calls");
      assert.equal(call.tag, "call-call-789");
      assert.equal(call.callId, "call-789");
    } finally {
      delete process.env.FCM_SERVICE_ACCOUNT_JSON;
      resetFcmCache();
    }
  });

  let supportPhotoId = "";
  test("POST /api/support: signed out or Bearer, JSON always, de-duped, photo private in R2", async () => {
    const support = await import("../app/api/support/route");
    const base = { type: "broken", message: "  QA TEST the map is blank  ", photo: null, diagnostics: null, locale: "en" };
    // Signed out works.
    const out = await support.POST(req("/api/support", { body: { ...base, clientMessageId: "11111111-1111-4111-8111-111111111111" } }));
    assert.equal(out.status, 201);
    const o = await out.json();
    assert.equal(o.ok, true); assert.match(o.id, /^[0-9a-f-]{36}$/);
    // Bearer, with a JPEG and diagnostics.
    const cmid = "22222222-2222-4222-8222-222222222222";
    const body = { ...base, type: "idea", photo: JPEG, diagnostics: { appVersion: "2.0.3", versionCode: 203, deviceModel: "Pixel 8", osVersion: "Android 15" }, clientMessageId: cmid };
    const first = await support.POST(req("/api/support", { body, bearer: moshe.accessToken }));
    assert.equal(first.status, 201);
    const f = await first.json();
    const again = await support.POST(req("/api/support", { body, bearer: moshe.accessToken }));
    assert.equal(again.status, 201);
    assert.deepEqual(await again.json(), f);
    const { getSupportMessage } = await import("../lib/support-store");
    const stored = await getSupportMessage(f.id);
    assert.equal(stored?.message, "QA TEST the map is blank");
    assert.equal(stored?.traveler?.participantId, moshe.participant.id);
    assert.equal(stored?.via, "app");
    assert.match(stored?.photoMediaId ?? "", /^m-/);
    supportPhotoId = stored!.photoMediaId!;
    // Members of no conversation: GET /api/media never serves a support photo.
    assert.equal((await media.GET(req(`/api/media?id=${supportPhotoId}&share=${TRIP_SHARE}`, { bearer: moshe.accessToken }))).status, 403);
    assert.equal((await media.GET(req(`/api/media?id=${supportPhotoId}`))).status, 401);
    // An expired or forged Bearer is ignored, never a 401: support still arrives.
    const stale = await support.POST(req("/api/support", { body: { ...base, clientMessageId: "33333333-3333-4333-8333-333333333333" }, bearer: "wgia1.forged.token" }));
    assert.equal(stale.status, 201);
    // Validation is JSON with {error, message}.
    for (const [bad, error] of [
      [{ ...base, type: "rant", clientMessageId: "44444444-4444-4444-8444-444444444444" }, "bad_type"],
      [{ ...base, message: "   ", clientMessageId: "44444444-4444-4444-8444-444444444445" }, "bad_message"],
      [{ ...base, message: "x".repeat(2001), clientMessageId: "44444444-4444-4444-8444-444444444446" }, "bad_message"],
      [{ ...base, photo: "data:image/png;base64,iVBORw0KGgo=", clientMessageId: "44444444-4444-4444-8444-444444444447" }, "bad_photo"],
      [{ ...base, diagnostics: { appVersion: "2.0.3" }, clientMessageId: "44444444-4444-4444-8444-444444444448" }, "bad_diagnostics"],
      [{ ...base, clientMessageId: "not-a-uuid" }, "bad_client_message_id"],
      [{ ...base, locale: "fr", clientMessageId: "44444444-4444-4444-8444-444444444449" }, "bad_locale"],
    ] as const) {
      const res = await support.POST(req("/api/support", { body: bad }));
      assert.equal(res.status, 400, error);
      const j = await res.json();
      assert.equal(j.error, error); assert.equal(typeof j.message, "string");
    }
    const notJson = await support.POST(req("/api/support", { raw: "<html>" }));
    assert.equal(notJson.status, 400);
    assert.match(notJson.headers.get("content-type") ?? "", /json/);
    const big = `data:image/jpeg;base64,${Buffer.alloc(2 * 1024 * 1024 + 3).toString("base64")}`;
    const tooBig = await support.POST(req("/api/support", { body: { ...base, photo: big, clientMessageId: "55555555-5555-4555-8555-555555555555" } }));
    assert.equal(tooBig.status, 413);
    assert.equal((await support.GET()).status, 405);
  });

  test("POST /api/support is rate-limited per address with Retry-After", async () => {
    const support = await import("../app/api/support/route");
    const one = (i: number) => new NextRequest(new URL("/api/support", "https://whitegloveitineraries.com"), {
      method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "10.9.9.9" },
      body: JSON.stringify({ type: "other", message: "QA TEST rate", photo: null, diagnostics: null, locale: "he", clientMessageId: `66666666-6666-4666-8666-${String(i).padStart(12, "0")}` }),
    });
    const statuses: number[] = [];
    let retryAfter: string | null = null;
    for (let i = 0; i < 11; i++) { const r = await support.POST(one(i)); statuses.push(r.status); if (r.status === 429) retryAfter = r.headers.get("retry-after"); }
    assert.deepEqual(statuses, [...Array(10).fill(201), 429]);
    assert.ok(Number(retryAfter) > 0);
    // A retry of one already stored is still its success, even when limited.
    assert.equal((await support.POST(one(0))).status, 201);
  });

  test("the support email goes to the contact inbox with the photo attached, and a failure is logged", async () => {
    const { sendSupportMessage } = await import("../lib/email");
    const realFetch = globalThis.fetch;
    const sent: { body: string }[] = [];
    let fail = false;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith("https://api.resend.com")) {
        sent.push({ body: String(init?.body ?? "") });
        return fail ? new Response(JSON.stringify({ message: "nope" }), { status: 500 }) : new Response(JSON.stringify({ id: "re_1" }), { status: 200 });
      }
      return realFetch(input, init);
    }) as typeof fetch;
    process.env.RESEND_API_KEY = "re_test_not_real";
    try {
      const msg = { id: "77777777-7777-4777-8777-777777777777", type: "broken", message: "QA TEST email", locale: "en", via: "app", diagnostics: null, photoBase64: "/9j/AA==" };
      assert.equal(await sendSupportMessage(msg), true);
      const payload = JSON.parse(sent[0].body);
      assert.match(JSON.stringify(payload.to), /contact@whitegloveitineraries\.com/);
      assert.equal(payload.attachments[0].content, "/9j/AA==");
      fail = true;
      assert.equal(await sendSupportMessage({ ...msg, id: "77777777-7777-4777-8777-777777777778" }), false);
      const log = JSON.stringify(await lb.raw(["GET", "white-glove:email-log"]));
      assert.match(log, /support message/);
    } finally {
      globalThis.fetch = realFetch;
      delete process.env.RESEND_API_KEY;
    }
  });

  test("push register and unregister say sendingEnabled: false without the FCM secret, true with a valid one", async () => {
    const register = await import("../app/api/push/register/route");
    const unregister = await import("../app/api/push/unregister/route");
    const settings = { enabled: true, types: { chat: true, update: true } };
    const reg = () => register.POST(req("/api/push/register", { body: { token: "sending-flag-token-dddddddddddddd", platform: "android", locale: "en", timeZone: "UTC", appVersion: "2.0.3", settings }, bearer: dina.accessToken }));
    const un = () => unregister.POST(req("/api/push/unregister", { body: { token: "sending-flag-token-dddddddddddddd" }, bearer: dina.accessToken }));
    const savedFcm = process.env.FCM_SERVICE_ACCOUNT_JSON;
    try {
      // Not configured (as on a preview): the phone is told sending is off.
      delete process.env.FCM_SERVICE_ACCOUNT_JSON;
      resetFcmCache();
      let res = await reg();
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { ok: true, sendingEnabled: false, sends: ["chat", "update", "call"] });
      res = await un();
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { ok: true, sendingEnabled: false });
      // Present but unusable: still off.
      for (const bad of ["not json", JSON.stringify({ client_email: "x@y", project_id: "p" })]) {
        process.env.FCM_SERVICE_ACCOUNT_JSON = bad;
        resetFcmCache();
        assert.deepEqual(await (await reg()).json(), { ok: true, sendingEnabled: false, sends: ["chat", "update", "call"] });
      }
      // Configured (as production is now): on.
      process.env.FCM_SERVICE_ACCOUNT_JSON = SERVICE_ACCOUNT;
      resetFcmCache();
      res = await reg();
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { ok: true, sendingEnabled: true, sends: ["chat", "update", "call"] });
      res = await un();
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { ok: true, sendingEnabled: true });
      // The Bearer check still comes first, and its shape is unchanged.
      const dead = await register.POST(req("/api/push/register", { body: { token: "x".repeat(30) }, bearer: "not-a-token" }));
      assert.equal(dead.status, 401);
      const dj = await dead.json();
      assert.equal(dj.ok, undefined); assert.equal(dj.sendingEnabled, undefined); assert.equal(dj.error, "unauthorized");
      const badBody = await register.POST(req("/api/push/register", { body: { token: "short" }, bearer: dina.accessToken }));
      assert.equal(badBody.status, 400);
      assert.equal((await badBody.json()).sendingEnabled, undefined);
    } finally {
      if (savedFcm === undefined) delete process.env.FCM_SERVICE_ACCOUNT_JSON; else process.env.FCM_SERVICE_ACCOUNT_JSON = savedFcm;
      resetFcmCache();
    }
  });

  test("locale \"es\" is stored by push register and accepted by support; unknown locales keep their old behavior", async () => {
    const { readPushLocale } = await import("../lib/fcm-notify");
    assert.equal(readPushLocale("es"), "es");
    assert.equal(readPushLocale("he"), "he");
    assert.equal(readPushLocale("en"), "en");
    for (const other of [undefined, "fr", "es-MX", "ES", 5]) assert.equal(readPushLocale(other), "en");

    const register = await import("../app/api/push/register/route");
    const group = await I.tripGroup(OWNER, "trip1");
    const token = "spanish-locale-token-eeeeeeeeeeee";
    const res = await register.POST(req("/api/push/register", { body: { token, platform: "android", locale: "es", timeZone: "UTC", appVersion: "2.0.3", settings: { enabled: true, types: { chat: true } } }, bearer: dina.accessToken }));
    assert.equal(res.status, 200);
    const stored = JSON.parse(await lb.raw(["HGET", `white-glove:fcm:reg:${group}:${dina.participant.id}`, token]) as string);
    assert.equal(stored.locale, "es");
    await (await import("../app/api/push/unregister/route")).POST(req("/api/push/unregister", { body: { token }, bearer: dina.accessToken }));

    const support = await import("../app/api/support/route");
    const es = await support.POST(req("/api/support", { body: { type: "idea", message: "QA TEST mensaje en español", photo: null, diagnostics: null, locale: "es", clientMessageId: "88888888-8888-4888-8888-888888888888" } }));
    assert.equal(es.status, 201);
    const { getSupportMessage } = await import("../lib/support-store");
    assert.equal((await getSupportMessage((await es.json()).id))?.locale, "es");
    const fr = await support.POST(req("/api/support", { body: { type: "idea", message: "QA TEST", photo: null, diagnostics: null, locale: "fr", clientMessageId: "99999999-9999-4999-8999-999999999999" } }));
    assert.equal(fr.status, 400);
    assert.equal((await fr.json()).error, "bad_locale");
  });

  test("a photo or voice note push says Foto / Nota de voz on a device registered with locale es", async () => {
    const register = await import("../app/api/push/register/route");
    const unregister = await import("../app/api/push/unregister/route");
    const { notifyTripChatPush } = await import("../lib/fcm-notify");
    const token = "sara-spanish-token-ffffffffffffff";
    const reg = await register.POST(req("/api/push/register", { body: { token, platform: "android", locale: "es", timeZone: "UTC", appVersion: "2.0.3", settings: { enabled: true, types: { chat: true } } }, bearer: sara.accessToken }));
    assert.equal(reg.status, 200);
    const savedFcm = process.env.FCM_SERVICE_ACCOUNT_JSON;
    process.env.FCM_SERVICE_ACCOUNT_JSON = SERVICE_ACCOUNT;
    resetFcmCache();
    try {
      const { fetcher, calls } = stubFetch((call) => call.url.includes("oauth2") ? tokenReply() : new Response("{}", { status: 200 }));
      const group = await I.tripGroup(OWNER, "trip2");
      for (const [kind, word] of [["image", "Foto"], ["audio", "Nota de voz"]] as const) {
        calls.length = 0;
        await notifyTripChatPush({ group, senderId: "someone-else", senderName: "Ana", shareId: TRIP2_SHARE, message: { text: "", kind } }, fetcher);
        const sends = calls.filter((c) => c.url.includes("fcm.googleapis.com") && c.body.includes(token));
        assert.equal(sends.length, 1, kind);
        assert.equal(JSON.parse(sends[0].body).message.data.text, word);
      }
    } finally {
      if (savedFcm === undefined) delete process.env.FCM_SERVICE_ACCOUNT_JSON; else process.env.FCM_SERVICE_ACCOUNT_JSON = savedFcm;
      resetFcmCache();
      await unregister.POST(req("/api/push/unregister", { body: { token }, bearer: sara.accessToken }));
    }
  });

  test("vc112: chat pushes carry messageId when the message has an id (built payload)", async () => {
    const register = await import("../app/api/push/register/route");
    const settings = { enabled: true, types: { chat: true, update: true, call: true } };
    assert.equal((await register.POST(req("/api/push/register", { body: { token: "sara-msgid-token-ffffffffffffffff", platform: "android", locale: "en", timeZone: "UTC", appVersion: "2.0.5", settings }, bearer: sara.accessToken }))).status, 200);
    const { notifyTripChatPush } = await import("../lib/fcm-notify");
    process.env.FCM_SERVICE_ACCOUNT_JSON = SERVICE_ACCOUNT;
    resetFcmCache();
    try {
      const { fetcher, calls } = stubFetch((call) => call.url.includes("oauth2") ? tokenReply() : new Response("{}", { status: 200 }));
      const group = await I.tripGroup(OWNER, "trip2");
      await notifyTripChatPush({ group, senderId: "someone-else", senderName: "Ana", shareId: TRIP2_SHARE, message: { id: "msg-abc", text: "At the gate" } }, fetcher);
      await notifyTripChatPush({ group, senderId: "someone-else", senderName: "Ana", shareId: TRIP2_SHARE, message: { text: "At the gate" } }, fetcher);
      const chatSends = calls.filter((c) => c.url.includes("fcm.googleapis.com")).map((c) => JSON.parse(c.body).message.data as Record<string, string>);
      assert.ok(chatSends.length >= 2);
      const withId = chatSends.find((d) => d.tag === "chat-msg-abc")!;
      const withoutId = chatSends.find((d) => d.tag !== "chat-msg-abc")!;
      assert.ok(withId && withoutId);
      assert.ok(chatSends.filter((d) => d.tag === "chat-msg-abc").every((d) => d.messageId === "msg-abc"));
      assert.ok(chatSends.filter((d) => d.tag !== "chat-msg-abc").every((d) => !("messageId" in d)));
      assert.equal(withId.messageId, "msg-abc");
      assert.equal(withId.tag, "chat-msg-abc");
      assert.equal("messageId" in withoutId, false);
      assert.equal(withoutId.tag, "chat-" + TRIP2_SHARE);
      assert.equal(withId.type, "chat");
      assert.equal(withId.text, "At the gate");
    } finally {
      delete process.env.FCM_SERVICE_ACCOUNT_JSON;
      resetFcmCache();
    }
  });

  test("vc112: the call-over push is data-only with callState, tag, channelId and a non-future expiresAt, and no title, message or text (built payload)", async () => {
    const { notifyTripCallOverPush } = await import("../lib/fcm-notify");
    process.env.FCM_SERVICE_ACCOUNT_JSON = SERVICE_ACCOUNT;
    resetFcmCache();
    try {
      const group = await I.tripGroup(OWNER, "trip2");
      for (const callState of ["answered", "declined", "cancelled", "ended"] as const) {
        const { fetcher, calls } = stubFetch((call) => call.url.includes("oauth2") ? tokenReply() : new Response("{}", { status: 200 }));
        const past = new Date(Date.now() - 5000).toISOString();
        const out = await notifyTripCallOverPush({ group, actorId: "someone-else", shareId: TRIP2_SHARE, callId: "call-over-1", callState, expiresAt: past }, fetcher);
        assert.ok(out.sent >= 1, callState);
        const sends = calls.filter((c) => c.url.includes("fcm.googleapis.com")).map((c) => JSON.parse(c.body).message);
        assert.equal(sends.length, out.sent);
        for (const m of sends) {
          assert.equal("notification" in m, false);
          assert.equal(m.android?.priority, "HIGH");
          const d = m.data as Record<string, string>;
          assert.equal(d.type, "call");
          assert.equal(d.callState, callState);
          assert.equal(d.callId, "call-over-1");
          assert.equal(d.tag, "call-call-over-1");
          assert.equal(d.channelId, "wgi-calls");
          for (const k of ["title", "message", "text"]) assert.equal(k in d, false, k);
          assert.equal(d.expiresAt, past);
          assert.ok(Date.parse(d.expiresAt) <= Date.now());
        }
        // A future expiresAt is pulled back so older apps drop the push.
        const future = await notifyTripCallOverPush({ group, actorId: "someone-else", shareId: TRIP2_SHARE, callId: "call-over-1", callState, expiresAt: new Date(Date.now() + 60_000).toISOString() }, fetcher);
        assert.ok(future.sent >= 1);
        const last = JSON.parse(calls.filter((c) => c.url.includes("fcm.googleapis.com")).at(-1)!.body).message.data;
        assert.ok(Date.parse(last.expiresAt) <= Date.now());
      }
    } finally {
      delete process.env.FCM_SERVICE_ACCOUNT_JSON;
      resetFcmCache();
    }
  });

  test("declined call-over: every member except the caller, whoever the caller is", async (t) => {
    const org = ok(await I.loginForNative(OWNER, PASSWORD, TRIP_SHARE));
    const register = await import("../app/api/push/register/route");
    const settings = { enabled: true, types: { chat: true, update: true, call: true } };
    for (const [who, token] of [[org.accessToken, "org-decline-token-111111111111111"], [dina.accessToken, "dina-decline-token-22222222222222"], [moshe.accessToken, "moshe-decline-token-3333333333333"]] as const) {
      assert.equal((await register.POST(req("/api/push/register", { body: { token, platform: "android", locale: "en", timeZone: "UTC", appVersion: "2.0.5", versionCode: 112, settings }, bearer: who }))).status, 200);
    }
    const { handleTripCall } = await import("../lib/trip-call-route");
    const group = await I.tripGroup(OWNER, "trip1");
    const saved = { k: process.env.LIVEKIT_API_KEY, s: process.env.LIVEKIT_API_SECRET, u: process.env.LIVEKIT_URL, c: process.env.LIVEKIT_CONFIG };
    Object.assign(process.env, { LIVEKIT_API_KEY: "APIkey123", LIVEKIT_API_SECRET: "s3cret-for-tests-only", LIVEKIT_URL: "wss://wgi-test.livekit.cloud" });
    process.env.FCM_SERVICE_ACCOUNT_JSON = SERVICE_ACCOUNT;
    resetFcmCache();
    const realFetch = globalThis.fetch;
    const sent: { token: string; data: Record<string, string> }[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("oauth2.googleapis.com")) return tokenReply();
      if (url.includes("fcm.googleapis.com")) {
        const m = JSON.parse(String(init?.body ?? "{}")).message;
        sent.push({ token: m.token, data: m.data });
        return new Response("{}", { status: 200 });
      }
      return realFetch(input, init);
    }) as typeof fetch;
    const call = async (bearer: string, body: Record<string, unknown>) => {
      const res = await handleTripCall(req("/api/trip-group/calls", { body: { code: TRIP_SHARE, ...body }, bearer }));
      assert.equal(res.status, 200, JSON.stringify(body));
      return res.json();
    };
    const settle = () => new Promise((r) => setTimeout(r, 300));
    const declinedPushes = () => sent.filter((s) => s.data.type === "call" && s.data.callState === "declined");
    const clear = async () => { await lb.raw(["DEL", `white-glove:trip-call:${group}`]); sent.length = 0; };
    try {
      await t.test("a traveler calls and one member hasn't declined: no declined push", async () => {
        await clear();
        const start = await call(dina.accessToken, { action: "start" });
        await call(moshe.accessToken, { action: "decline", callId: start.call.id });
        await settle();
        assert.equal(declinedPushes().length, 0);
        await clear();
      });
      await t.test("a traveler calls and all other travelers plus the organizer decline: ends as declined", async () => {
        await clear();
        const start = await call(dina.accessToken, { action: "start" });
        const id = start.call.id as string;
        await call(moshe.accessToken, { action: "decline", callId: id });
        await settle();
        assert.equal(declinedPushes().length, 0);
        await call(org.accessToken, { action: "decline", callId: id });
        await settle();
        assert.ok(declinedPushes().length >= 1, "traveler call, all others declined");
        assert.ok(declinedPushes().every((p) => p.data.callId === id && p.data.tag === "call-" + id));
        assert.ok(!declinedPushes().some((p) => p.token.startsWith("org-decline")), "the last decliner is not told");
        await clear();
      });
      await t.test("an organizer calls and all travelers decline: ends as declined", async () => {
        await clear();
        const start = await call(org.accessToken, { action: "start" });
        const id = start.call.id as string;
        await call(dina.accessToken, { action: "decline", callId: id });
        await settle();
        assert.equal(declinedPushes().length, 0);
        await call(moshe.accessToken, { action: "decline", callId: id });
        await settle();
        assert.ok(declinedPushes().length >= 1, "organizer call, all travelers declined");
        await clear();
      });
    } finally {
      globalThis.fetch = realFetch;
      // Leave the registrations as they were, so later tests count the same push tokens.
      const unregister = await import("../app/api/push/unregister/route");
      for (const [who, token] of [[org.accessToken, "org-decline-token-111111111111111"], [dina.accessToken, "dina-decline-token-22222222222222"], [moshe.accessToken, "moshe-decline-token-3333333333333"]] as const) {
        await unregister.POST(req("/api/push/unregister", { body: { token }, bearer: who }));
      }
      await lb.raw(["DEL", `white-glove:trip-call:${group}`]).catch(() => undefined);
      delete process.env.FCM_SERVICE_ACCOUNT_JSON;
      resetFcmCache();
      for (const [name, v] of [["LIVEKIT_API_KEY", saved.k], ["LIVEKIT_API_SECRET", saved.s], ["LIVEKIT_URL", saved.u], ["LIVEKIT_CONFIG", saved.c]] as const) {
        if (v === undefined) delete process.env[name]; else process.env[name] = v;
      }
    }
  });

  test("deleting data takes a preview and a typed confirmation, then removes messages, files, push tokens and sign-ins", async () => {
    const del = await import("../app/api/account/delete-data/route");
    const group = await I.tripGroup(OWNER, "trip1");
    const blind = await del.POST(req("/api/account/delete-data", { body: { step: "confirm", confirm: "DELETE", confirmToken: "123.abc" }, bearer: moshe.accessToken }));
    assert.equal(blind.status, 400);
    const preview = await del.POST(req("/api/account/delete-data", { body: { step: "preview" }, bearer: moshe.accessToken }));
    assert.equal(preview.status, 200);
    const p = await preview.json();
    assert.equal(p.willDelete.chatMessages, 3);
    assert.equal(p.willDelete.photosAndVoiceNotes, 3);
    assert.equal(p.willDelete.account, false);
    assert.equal(p.willDelete.supportMessages, 1);
    const noWord = await del.POST(req("/api/account/delete-data", { body: { step: "confirm", confirmToken: p.confirmToken }, bearer: moshe.accessToken }));
    assert.equal(noWord.status, 400);
    const otherPerson = await del.POST(req("/api/account/delete-data", { body: { step: "confirm", confirm: "DELETE", confirmToken: p.confirmToken }, bearer: dina.accessToken }));
    assert.equal(otherPerson.status, 400);
    const done = await del.POST(req("/api/account/delete-data", { body: { step: "confirm", confirm: "DELETE", confirmToken: p.confirmToken }, bearer: moshe.accessToken }));
    assert.equal(done.status, 200);
    const d = (await done.json()).deleted;
    assert.equal(d.chatMessages, 3); assert.equal(d.photosAndVoiceNotes, 3); assert.equal(d.pushTokens, 2); assert.ok(d.tripSignIns >= 1);
    assert.equal(d.supportMessages, 1);
    const { getMediaFile } = await import("../lib/media");
    assert.equal(await getMediaFile(supportPhotoId), null);
    assert.equal((await media.GET(req(`/api/media?id=${photoId}&share=${DINA_DOOR}`, { bearer: dina.accessToken }))).status, 404);
    assert.equal((await I.verifyAccessToken(moshe.accessToken)).ok, false);
    assert.deepEqual(await lb.raw(["HKEYS", `white-glove:fcm:reg:${group}:${moshe.participant.id}`]), []);
    // Dina's own data is untouched.
    assert.equal((await I.verifyAccessToken(dina.accessToken)).ok, true);
  });

  test("signed in on the website, deletion covers the account and its messages on every trip it was invited to", async () => {
    const del = await import("../app/api/account/delete-data/route");
    const { createAccountSession, accountCookieName } = await import("../lib/account-session");
    const sent = await chat.POST(req("/api/trip-group", { body: { code: DINA_DOOR, action: "send", text: "QA TEST from Dina" }, bearer: dina.accessToken }));
    assert.equal(sent.status, 200);
    const cookie = `${accountCookieName()}=${createAccountSession(DINA)}`;
    const asDina = (body: unknown) => new NextRequest(new URL("/api/account/delete-data", "https://whitegloveitineraries.com"), {
      method: "POST", headers: { "content-type": "application/json", cookie, "x-forwarded-for": "10.3.0.1" }, body: JSON.stringify(body),
    });
    const nobody = await del.POST(req("/api/account/delete-data", { body: { step: "preview" } }));
    assert.equal(nobody.status, 401);
    const p = await (await del.POST(asDina({ step: "preview" }))).json();
    assert.equal(p.scope, "everything");
    assert.equal(p.willDelete.account, true);
    assert.ok(p.willDelete.chatMessages >= 1, JSON.stringify(p.willDelete));
    const done = await del.POST(asDina({ step: "confirm", confirm: "DELETE", confirmToken: p.confirmToken }));
    assert.equal(done.status, 200);
    const d = (await done.json()).deleted;
    assert.equal(d.account, true);
    assert.ok(d.chatMessages >= 1);
    assert.equal(await lb.raw(["GET", `white-glove:account:${DINA}`]), null);
    const group = await I.tripGroup(OWNER, "trip1");
    const rows = await lb.raw(["LRANGE", `white-glove:trip-group:${group}`, 0, -1]) as string[];
    assert.ok(!rows.some((r) => r.includes("QA TEST from Dina")));
  });
});

test("quiet hours sent by an older app are ignored and never block a push", () => {
  const parsed = readRegistration({ token: "f".repeat(40), platform: "android", locale: "en", timeZone: "America/New_York", appVersion: "2.0.3",
    settings: { enabled: true, types: { chat: true, call: true }, quietHours: { start: "00:00", end: "23:59" } } }, "SHARE", 1);
  assert.ok(parsed);
  assert.equal("quietHours" in parsed.registration.settings, false);
  assert.equal(wantsPush(parsed.registration, "chat"), true);
  assert.equal(wantsPush(parsed.registration, "call"), true);
  // A registration stored before this change still carries settings.quietHours.
  const stored = { ...parsed.registration, settings: { ...parsed.registration.settings, quietHours: { start: "00:00", end: "23:59" } } } as typeof parsed.registration;
  assert.equal(wantsPush(stored, "chat"), true);
});

const callReg = (appVersion: string | undefined, call: boolean | undefined, versionCode?: unknown) => readRegistration({ token: "f".repeat(40), platform: "android", locale: "en", timeZone: "UTC",
  ...(appVersion === undefined ? {} : { appVersion }), ...(versionCode === undefined ? {} : { versionCode }),
  settings: { enabled: true, types: { chat: true, ...(call === undefined ? {} : { call }) } } }, "SHARE", 1)!.registration;

test("versionCode is stored as a number, a numeric string is accepted, anything else is stored as null", () => {
  assert.equal(callReg("2.0.5", true, 111).versionCode, 111);
  assert.equal(callReg("2.0.5", true, "112").versionCode, 112);
  assert.equal(callReg("2.0.5", true, " 110 ").versionCode, 110);
  for (const bad of ["abc", "", "11.5", 11.5, true, null, {}, [111], Number.NaN]) {
    assert.equal(readVersionCode(bad), null, JSON.stringify(bad));
    assert.equal(callReg("2.0.5", true, bad).versionCode, null, JSON.stringify(bad));
  }
  assert.equal(callReg("2.0.5", true).versionCode, null);
});

test("call pushes default to on when versionCode is missing, invalid or below 111; vc111 on keeps the traveler's choice", () => {
  // Missing versionCode: call on, whatever appVersion says.
  for (const v of ["2.0.5", "2.0.6", "3.0.0", "", undefined]) {
    assert.equal(callDefaultedOff(undefined), true);
    assert.equal(callReg(v, false).settings.types.call, true, "register " + String(v));
    assert.equal(wantsPush(callReg(v, false), "call"), true, "wants " + String(v));
  }
  // Below 111, or invalid: call on.
  for (const vc of [110, "110", 0, "abc"]) {
    assert.equal(callDefaultedOff(vc), true, String(vc));
    assert.equal(callReg("2.0.5", false, vc).settings.types.call, true, "register " + String(vc));
    assert.equal(wantsPush(callReg("2.0.5", false, vc), "call"), true, "wants " + String(vc));
  }
  // vc111 still reports appVersion "2.0.5": the choice is respected.
  assert.equal(callDefaultedOff(111), false);
  assert.equal(callReg("2.0.5", false, 111).settings.types.call, false);
  assert.equal(wantsPush(callReg("2.0.5", false, 111), "call"), false);
  assert.equal(wantsPush(callReg("2.0.5", false, "111"), "call"), false);
  assert.equal(wantsPush(callReg("2.0.5", true, 111), "call"), true);
  // vc112 with call on.
  assert.equal(callReg("2.0.6", true, 112).settings.types.call, true);
  assert.equal(wantsPush(callReg("2.0.6", true, 112), "call"), true);
  assert.equal(wantsPush(callReg("2.0.6", false, 112), "call"), false);
});

test("notifications off blocks call pushes at every versionCode", () => {
  for (const vc of [undefined, 110, 111, 112]) {
    for (const call of [true, false, undefined]) {
      const off = callReg("2.0.5", call, vc);
      off.settings.enabled = false;
      assert.equal(wantsPush(off, "call"), false, `${String(vc)} ${String(call)}`);
    }
  }
});

test("stored registrations without versionCode that hold the old call=false default still get call pushes", () => {
  for (const v of ["2.0.5", "2.0.3", ""]) {
    const stored = callReg(v, true);
    delete stored.versionCode;
    stored.settings.types.call = false;
    assert.equal(wantsPush(stored, "call"), true, v);
    // Stored by an earlier server with versionCode null is the same.
    assert.equal(wantsPush({ ...stored, versionCode: null }, "call"), true, v + " null");
    stored.settings.enabled = false;
    assert.equal(wantsPush(stored, "call"), false, v + " off");
  }
  // A stored vc111 record keeps its call=false.
  const stored111 = callReg("2.0.5", false, 111);
  stored111.settings.types.call = false;
  assert.equal(wantsPush(stored111, "call"), false);
});


test("vc112 keeps the call rule: versionCode 111 and 112 respect call=false; missing, invalid or below 111 is on", () => {
  for (const vc of [111, 112, "112"]) {
    assert.equal(callDefaultedOff(vc), false, String(vc));
    assert.equal(wantsPush(callReg("2.0.5", false, vc), "call"), false, String(vc));
  }
  for (const vc of [undefined, "abc", 110]) assert.equal(wantsPush(callReg("2.0.5", false, vc), "call"), true, String(vc));
  const off = callReg("2.0.5", true, 112); off.settings.enabled = false;
  assert.equal(wantsPush(off, "call"), false);
});
