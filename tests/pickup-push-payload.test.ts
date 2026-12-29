import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { pickupTimeChange } from "../data/trip-changes";
import { pickupPushBody } from "../lib/fcm-notify";

test("pickup change carries old and new time and item id", () => {
  const prev = { activities: [{ id: "hotel-pickup", name: "Hotel pickup", date: "2027-06-13", startTime: "09:30" }] } as never;
  const next = { activities: [{ id: "hotel-pickup", name: "Hotel pickup", date: "2027-06-13", startTime: "10:15" }] } as never;
  assert.deepEqual(pickupTimeChange(prev, next), { itemId: "hotel-pickup", oldTime: "09:30", newTime: "10:15" });
});

test("pickup push body is localized and isolates the Hebrew arrow", () => {
  assert.equal(pickupPushBody("en", "09:30", "10:15"), "Pickup time changed: 09:30 → 10:15");
  assert.match(pickupPushBody("es", "09:30", "10:15"), /09:30 → 10:15/);
  const he = pickupPushBody("he", "09:30", "10:15");
  assert.match(he, /\u2066←\u2069/);
});

test("push and feed carry the pickup data shape", () => {
  const fcm = readFileSync(new URL("../lib/fcm-notify.ts", import.meta.url), "utf8");
  const core = readFileSync(new URL("../lib/account-itinerary-core.ts", import.meta.url), "utf8");
  assert.match(fcm, /change: "pickup"/);
  assert.match(fcm, /channelId: "wgi-trip"/);
  assert.match(fcm, /oldTime: input\.pickup\.oldTime/);
  assert.match(fcm, /newTime: input\.pickup\.newTime/);
  assert.match(fcm, /itemId: input\.pickup\.itemId/);
  assert.match(core, /change\.feed/);
  assert.match(core, /change: "pickup"/);
});
