import { test } from "node:test";
import assert from "node:assert/strict";
import { audioConnection, callError, openCall, readReply } from "../components/companion/voice/core";
import { callCopy } from "../components/companion/voice/copy";
const future = new Date(Date.now() + 60_000).toISOString();
const past = new Date(Date.now() - 60_000).toISOString();
test("only active/unexpired calls can open", () => {
  const call = { id: "test", state: "active", incoming: true, expiresAt: future } as const;
  assert.equal(openCall(call), call);
  assert.equal(openCall({ ...call, expiresAt: past }), null);
  assert.equal(openCall({ ...call, state: "declined" }), null);
});
test("reject malformed responses and expired or non-LiveKit transports", () => {
  const connection = { url: "wss://example.livekit.cloud", token: "synthetic-only", expiresAt: future };
  assert.equal(readReply({ ok: true, call: null }).call, null);
  assert.throws(() => readReply({ ok: true }));
  assert.throws(() => readReply({ ok: true, call: { id: "x" } }));
  assert.equal(audioConnection(connection), connection);
  for (const url of ["ws://example.livekit.cloud", "wss://example.livekit.cloud.evil.test", "wss://example.livekit.cloud@evil.test", "wss://evil.test"]) {
    assert.throws(() => audioConnection({ ...connection, url }), /unavailable/);
  }
  assert.throws(() => audioConnection({ ...connection, expiresAt: past }), /unavailable/);
});
test("friendly errors include quota rejection, accept race, and microphone denial", () => {
  assert.equal(callError({ status: 503 }), "unavailable");
  assert.equal(callError({ code: "calls_unavailable" }), "unavailable");
  assert.equal(callError({ status: 409 }), "busy");
  assert.equal(callError({ name: "NotAllowedError" }), "microphone");
});
test("all three languages provide the same control and error keys", () => {
  const expected = Object.keys(callCopy("en-US"));
  for (const lang of ["es-US", "he-IL", "iw_IL"]) assert.deepEqual(Object.keys(callCopy(lang)), expected);
  assert.equal(callCopy("es").start, "Iniciar llamada de voz");
  assert.equal(callCopy("he").end, "סיום שיחה");
});

test("LiveKit is allowed only when the trip viewer explicitly requests it", async () => {
  const { contentSecurityPolicy } = await import("../lib/csp-policy");
  const base = contentSecurityPolicy("/api/csp-report");
  const trip = contentSecurityPolicy("/api/csp-report", { tripVoice: true });
  assert.doesNotMatch(base, /livekit/);
  assert.match(trip, /connect-src [^;]*https:\/\/\*\.livekit\.cloud wss:\/\/\*\.livekit\.cloud/);
});
