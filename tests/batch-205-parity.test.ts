import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { liveKitConfig } from "../lib/livekit-token";
import { callNoteFor } from "../components/companion/TripCallButton";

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
  assert.equal(callNoteFor(200), "app");
  const src = readFileSync("lib/trip-page-copy.ts", "utf8");
  assert.match(src, /You’re offline\. Calls need an internet connection; try again when you’re back online\./);
  assert.match(src, /Couldn’t check whether calls are on\. Try again in a moment\./);
});

test("trip tabs use the app 2.0.5 names in EN/ES/HE, bell opens updates, header shows the person", () => {
  const copy = readFileSync("lib/trip-page-copy.ts", "utf8");
  const src = readFileSync("components/companion/FamilyTripShell.tsx", "utf8");
  assert.match(copy, /home: "Trip", messages: "Messages", wallet: "Wallet", profile: "You"/);
  assert.match(copy, /home: "Viaje", messages: "Mensajes", wallet: "Billetera", profile: "Perfil"/);
  assert.match(copy, /home: "הטיול", messages: "הודעות", wallet: "ארנק", profile: "הפרופיל שלי"/);
  assert.match(src, /onClick=\{\(\) => go\("alerts"\)\}/);
  assert.match(src, /data-testid="header-person"/);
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
