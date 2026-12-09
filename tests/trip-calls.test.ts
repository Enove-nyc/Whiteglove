import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { callView, RING_MS, transitionCall } from "../lib/trip-call-policy";
import { callConnection, closeCallMedia, readCallConfig } from "../lib/trip-call-livekit";
import { runTripCall } from "../lib/trip-call-store";
import { readRegistration, tripCallPushData, wantsPush } from "../lib/fcm-notify";

const T = Date.UTC(2026, 11, 9, 12);
const id = "11111111-1111-4111-8111-111111111111";
const env = { WGI_TRIP_CALLS: "1", LIVEKIT_URL: "wss://synthetic.livekit.cloud", LIVEKIT_API_KEY: "stub-key", LIVEKIT_API_SECRET: "stub-test-signing-value" };
const cfg = readCallConfig(env)!;
const call = () => transitionCall(null, "first", "start", "", T, id).write!;
const base64Json = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

test("call feature is off by default and only accepts a LiveKit Cloud websocket origin", () => {
  assert.equal(readCallConfig({ ...env, WGI_TRIP_CALLS: undefined }), null);
  assert.equal(readCallConfig({ ...env, LIVEKIT_API_SECRET: "" }), null);
  for (const wrong of ["ws://synthetic.livekit.cloud", "wss://synthetic.livekit.cloud.evil.example", "wss://synthetic.livekit.cloud:88", "wss://synthetic.livekit.cloud/evil", "wss://secret@synthetic.livekit.cloud"])
    assert.equal(readCallConfig({ ...env, LIVEKIT_URL: wrong }), null, wrong);
  assert.equal(cfg.url, env.LIVEKIT_URL);
});

test("ringer, decline, first answer, stale action and end lifecycle are separated", () => {
  const ring = call();
  assert.equal(ring.expiresAt, T + RING_MS);
  assert.equal(callView(ring, "first")?.incoming, false);
  assert.equal(callView(ring, "second")?.incoming, true);
  assert.equal(transitionCall(ring, "first", "start", "", T, id).created, undefined);
  assert.equal(transitionCall(ring, "third", "start", "", T, id).conflict, true);
  assert.equal(transitionCall(ring, "second", "join", "wrong-call-id", T, "").conflict, true);
  const declined = transitionCall(ring, "third", "decline", id, T, "");
  assert.equal(callView(declined.call, "third", true)?.state, "declined");
  assert.equal(callView(declined.call, "third"), null);
  assert.equal(transitionCall(declined.write!, "third", "join", id, T, "").conflict, true);
  assert.equal(transitionCall(declined.write!, "first", "join", id, T, "").join, true);
  const active = transitionCall(declined.write!, "second", "join", id, T + 2, "").write!;
  assert.equal(active.state, "active");
  assert.equal(active.answerer, "second");
  assert.equal(callView(active, "third"), null);
  assert.equal(transitionCall(active, "third", "end", id, T + 3, "").conflict, true);
  assert.equal(transitionCall(active, "third", "join", id, T + 3, "").conflict, true);
  const end = transitionCall(active, "first", "end", id, T + 4, "");
  assert.equal(callView(end.call, "second")?.state, "ended");
  assert.equal(transitionCall(end.write!, "second", "join", id, T + 5, "").conflict, true);
  assert.equal(transitionCall(ring, "second", "join", id, T + RING_MS, "").conflict, true);
});

test("compare-and-set issues only one start notification and reserves only one answering seat", async () => {
  const data = new Map<string, string>();
  const cmd = async (args: (string | number)[]) => {
    if (args[0] === "GET") return data.get(String(args[1])) ?? null;
    assert.equal(args[0], "EVAL");
    const [, , , k, old, next] = args.map(String);
    if ((data.get(k) ?? "") !== old) return 0;
    data.set(k, next);
    return 1;
  };
  const attempt = (m: string, a: "start" | "join", group = "sample-trip") => runTripCall(group, m, a, a === "join" ? id : "", cmd, () => T, () => id);
  const starts = await Promise.all([attempt("first", "start"), attempt("third", "start")]);
  assert.equal(starts.filter(x => x.created).length, 1);
  assert.equal(starts.filter(x => x.conflict).length, 1);
  const owner = starts.find(x => x.created)?.call?.caller;
  const answers = await Promise.all(["first", "second", "third"].filter(m => m !== owner).map(m => attempt(m, "join")));
  assert.equal(answers.filter(x => x.join).length, 1);
  assert.equal(answers.filter(x => x.conflict).length, 1);
  assert.equal((await attempt("second", "join", "other-trip")).conflict, true);
});

test("media grant is signed, tied to a single room and verified member, expires quickly, allows only microphone publishing", async () => {
  const conn = await callConnection(cfg, id, "member", T + 35_000, T);
  const [header, claims, signature] = conn.token.split(".");
  assert.equal(base64Json(header).alg, "HS256");
  const payload = base64Json(claims);
  assert.equal(payload.iss, cfg.key);
  assert.equal(payload.sub, "member");
  assert.equal(payload.exp, T / 1000 + 35);
  assert.equal(payload.roomConfig.maxParticipants, 2);
  assert.deepEqual(payload.video, { room: "wgi-call-" + id, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: false, canPublishSources: ["microphone"] });
  assert.equal(signature, createHmac("sha256", cfg.secret).update(header + "." + claims).digest("base64url"));
  assert.equal(JSON.stringify(conn).includes(cfg.secret), false);
  await assert.rejects(() => callConnection(cfg, id, "member", T, T));
});

test("ending media tries to revoke both participants then delete the scoped room with a server-only admin grant", async () => {
  const requests: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.host, "synthetic.livekit.cloud");
    const token = new Headers(init?.headers).get("authorization")?.slice(7) ?? "";
    const claims = base64Json(token.split(".")[1]);
    assert.deepEqual(claims.video, url.pathname.endsWith("/DeleteRoom") ? { roomCreate: true } : { room: "wgi-call-" + id, roomAdmin: true });
    const data = JSON.parse(String(init?.body));
    assert.equal(data.room, "wgi-call-" + id);
    requests.push(url.pathname + (data.identity ?? ""));
    return new Response("{}", { status: 200 });
  };
  assert.equal(await closeCallMedia(cfg, id, ["one", "two"], fetcher, T), true);
  assert.deepEqual(requests.map(x => x.split("/").at(-1)), ["RemoveParticipantone", "RemoveParticipanttwo", "DeleteRoom"]);
});

test("call notifications require explicit opt-in and omit all media access material", () => {
  const body = { token: "synthetic-device-identifier", timeZone: "UTC" };
  const initial = readRegistration(body, "own-trip", T)!;
  assert.equal(wantsPush(initial.registration, "call", new Date(T)), false);
  const opted = readRegistration({ ...body, settings: { types: { call: true } } }, "own-trip", T)!;
  assert.equal(wantsPush(opted.registration, "call", new Date(T)), true);
  const silent = readRegistration({ ...body, settings: { types: { call: true }, quietHours: { start: "11:00", end: "14:00" } } }, "own-trip", T)!;
  assert.equal(wantsPush(silent.registration, "call", new Date(T)), false);
  const labels = ["en", "es", "he"] as const;
  const notifications = labels.map(locale => tripCallPushData({ locale, shareId: "own-trip", callId: id, expiresAt: T + RING_MS }));
  assert.equal(new Set(notifications.map(n => n.title)).size, 3);
  for (const data of notifications) {
    assert.equal(data.trip, "own-trip"); assert.equal(data.callId, id);
    assert.equal(data.type, "call"); assert.equal(data.route, "chat");
    assert.ok(!("token" in data || "url" in data || "room" in data));
  }
});
