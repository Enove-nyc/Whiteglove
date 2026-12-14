import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { liveKitConfig } from "../lib/livekit-token";
import { callNoteFor, isMicrophoneError, usableConnection } from "../components/companion/TripCallButton";
import { localDay, TRIP_COPY, CALL_COPY } from "../lib/trip-page-copy";

const URL_OK = "wss://example-project.livekit.cloud";

test("LIVEKIT_CONFIG (one combined secret) configures calls", () => {
  const cfg = liveKitConfig({ LIVEKIT_CONFIG: JSON.stringify({ url: URL_OK, apiKey: "k", apiSecret: "s" }) });
  assert.deepEqual(cfg, { url: URL_OK, apiKey: "k", apiSecret: "s" });
});

test("separate LIVEKIT_* names still work; broken combined JSON means calls off", () => {
  assert.ok(liveKitConfig({ LIVEKIT_URL: URL_OK, LIVEKIT_API_KEY: "k", LIVEKIT_API_SECRET: "s" }));
  assert.equal(liveKitConfig({ LIVEKIT_CONFIG: "{not json" }), null);
  assert.equal(liveKitConfig({ LIVEKIT_CONFIG: JSON.stringify({ url: "https://x.example.com", apiKey: "k", apiSecret: "s" }) }), null);
  assert.equal(liveKitConfig({}), null);
});

test("web call button notes match app 2.0.5", () => {
  assert.equal(callNoteFor(null), "offline");
  assert.equal(callNoteFor(503), "notYet");
  assert.equal(callNoteFor(404), "notYet");
  assert.equal(callNoteFor(500), "checkFailed");
  assert.equal(callNoteFor(502), "checkFailed");
  assert.equal(callNoteFor(409), "busy");
  assert.equal(callNoteFor(200), "ready");
  const src = readFileSync("lib/trip-page-copy.ts", "utf8");
  assert.match(src, /You’re offline\. Calls need an internet connection; try again when you’re back online\./);
  assert.match(src, /Couldn’t check whether calls are on\. Try again in a moment\./);
});

test("trip tabs use the app 2.0.5 names in EN/ES/HE, bell opens updates, header shows the trip name (no person chip)", () => {
  const copy = readFileSync("lib/trip-page-copy.ts", "utf8");
  const src = readFileSync("components/companion/FamilyTripShell.tsx", "utf8");
  assert.match(copy, /home: "Trip", messages: "Messages", wallet: "Wallet", profile: "You"/);
  assert.match(copy, /home: "Viaje", messages: "Mensajes", wallet: "Billetera", profile: "Perfil"/);
  assert.match(copy, /home: "הטיול", messages: "הודעות", wallet: "ארנק", profile: "הפרופיל שלי"/);
  assert.match(src, /onClick=\{\(\) => go\("alerts"\)\}/);
  assert.doesNotMatch(src, /header-person/);
  assert.match(src, /data-testid="header-trip-name"/);
  assert.match(src, /dir=\{lang === "he" \? "rtl" : "ltr"\}/);
  assert.doesNotMatch(src, /"Itinerary"|"Updates"/);
});

test("Hebrew text: chat bubbles, composer and support textarea use dir=auto", () => {
  assert.match(readFileSync("components/SupportForm.tsx", "utf8"), /<textarea dir="auto"/);
  const app = readFileSync("components/companion/CompanionApp.tsx", "utf8");
  assert.match(app, /<div dir="auto" style=\{\{ \.\.\.bubble/);
});

test("wrangler.jsonc carries no preview-only ADMIN_HOST", () => {
  assert.doesNotMatch(readFileSync("wrangler.jsonc", "utf8"), /ADMIN_HOST/);
});

test("browser calls: livekit-client only through a dynamic import, LiveKit Cloud URLs only, mic denial is its own note", () => {
  const src = readFileSync("components/companion/TripCallButton.tsx", "utf8");
  assert.match(src, /await import\("livekit-client"\)/);
  assert.doesNotMatch(src, /^import .*livekit-client/m);
  assert.ok(usableConnection({ url: "wss://p.livekit.cloud", token: "t", expiresAt: new Date(Date.now() + 60000).toISOString() }));
  assert.equal(usableConnection({ url: "wss://evil.example.com", token: "t", expiresAt: new Date(Date.now() + 60000).toISOString() }), null);
  assert.equal(usableConnection({ url: "wss://p.livekit.cloud", token: "t", expiresAt: new Date(Date.now() - 1).toISOString() }), null);
  assert.equal(isMicrophoneError({ name: "NotAllowedError" }), true);
  assert.equal(isMicrophoneError(new Error("x")), false);
  for (const lang of ["en", "es", "he"] as const) for (const k of ["mute", "unmute", "hangUp", "microphone", "output"] as const) assert.ok(CALL_COPY[lang][k]);
});

test("trip content in ES/HE: localized day names, app 2.0.5 strings where the app has them", () => {
  assert.equal(localDay({ date: "2027-06-13", dow: "Sun", name: "Sunday 13 June" }, "en").name, "Sunday, June 13");
  assert.match(localDay({ date: "2027-06-13", dow: "Sun", name: "Sunday 13 June" }, "es").name, /domingo/);
  assert.match(localDay({ date: "2027-06-13", dow: "Sun", name: "Sunday 13 June" }, "he").name, /ראשון/);
  assert.equal(TRIP_COPY.es.nextUp, "A continuación");
  assert.equal(TRIP_COPY.he.dayOf, "יום {n} מתוך {total}");
  assert.equal(TRIP_COPY.es.privacy, "Política de privacidad");
});
