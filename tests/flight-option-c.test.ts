import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { Itinerary } from "@/data/itinerary";
import { buildNativeTripResponse } from "@/lib/native-trip";
import { PUSH_SENDS } from "@/lib/push-sends";
import {
  bookedDepartureMs,
  dueLeaveReminders,
  leaveRecordKey,
  leaveReminderDue,
  redisLeaveStore,
  renderTimeToLeaveEmail,
  sendDueLeaveReminders,
  type LeaveCandidate,
  type LeaveStore,
} from "@/lib/time-to-leave";

const trip = (flights: Itinerary["flights"], travelers: Itinerary["travelers"]): Itinerary => ({
  title: "Rome trip", startDate: "2027-06-01", endDate: "2027-06-08", flights, lodging: [], activities: [], travelers,
} as unknown as Itinerary);

const flight = { id: "f1", airline: "LY", flightNo: "LY 7", from: "JFK", to: "TLV", date: "2027-06-01", departTime: "18:00" };
const people = [{ id: "a", name: "Alice", email: "alice@example.com" }, { id: "b", name: "Bob", email: "bob@example.com" }];

function dep() {
  const d = bookedDepartureMs(flight);
  assert.ok(d, "JFK zone known");
  return d!.ms;
}

test("booked departure uses the departure airport zone (JFK is UTC-4 in June)", () => {
  assert.equal(new Date(dep()).toISOString(), "2027-06-01T22:00:00.000Z");
});

test("due from 3 hours before booked departure until departure, never after", () => {
  const d = dep();
  assert.equal(leaveReminderDue(d, d - 3 * 3600_000 - 1), false);
  assert.equal(leaveReminderDue(d, d - 3 * 3600_000), true);
  assert.equal(leaveReminderDue(d, d - 60_000), true);
  assert.equal(leaveReminderDue(d, d), false);
});

test("one candidate per traveler with an email, per due flight", () => {
  const d = dep();
  const list = dueLeaveReminders({ ownerEmail: "owner@example.com", tripId: "t1", shareId: "share123", itinerary: trip([flight], people), published: trip([flight], people) }, d - 2 * 3600_000);
  assert.deepEqual(list.map((c) => c.recipient.email).sort(), ["alice@example.com", "bob@example.com"]);
  assert.equal(new Set(list.map(leaveRecordKey)).size, 2);
  const early = dueLeaveReminders({ ownerEmail: "owner@example.com", tripId: "t1", itinerary: trip([flight], people), published: trip([flight], people) }, d - 5 * 3600_000);
  assert.equal(early.length, 0);
});

test("a canceled flight gets no reminder; a reinstated one (cancelled: false) does", () => {
  const d = dep();
  const now = d - 2 * 3600_000;
  const canceled = dueLeaveReminders({ ownerEmail: "o@example.com", tripId: "t1", itinerary: trip([{ ...flight, cancelled: true }], people), published: trip([{ ...flight, cancelled: true }], people) }, now);
  assert.equal(canceled.length, 0);
  const reinstated = dueLeaveReminders({ ownerEmail: "o@example.com", tripId: "t1", itinerary: trip([{ ...flight, cancelled: false }], people), published: trip([{ ...flight, cancelled: false }], people) }, now);
  assert.equal(reinstated.length, 2);
});

test("published copy decides, and invited email is used when the traveler has none", () => {
  const d = dep();
  const now = d - 3600_000;
  const list = dueLeaveReminders({
    ownerEmail: "o@example.com", tripId: "t1",
    itinerary: trip([flight], [{ id: "a", name: "Alice" }]),
    published: trip([{ ...flight, cancelled: true }], [{ id: "a", name: "Alice" }]),
    invitedEmails: { a: "invited@example.com" },
  }, now);
  assert.equal(list.length, 0, "published canceled flight wins");
  const list2 = dueLeaveReminders({ ownerEmail: "o@example.com", tripId: "t1", itinerary: trip([flight], [{ id: "a", name: "Alice" }]), published: trip([flight], [{ id: "a", name: "Alice" }]), invitedEmails: { a: "invited@example.com" } }, now);
  assert.deepEqual(list2.map((c) => c.recipient.email), ["invited@example.com"]);
});

function memoryStore() {
  const rec = new Map<string, string>();
  const optOut = new Set<string>();
  const store: LeaveStore = {
    async claim(key, now) {
      const v = rec.get(key);
      if (v === "sent") return false;
      if (v?.startsWith("sending:")) return false;
      void now;
      rec.set(key, "sending:" + now);
      return true;
    },
    async markSent(key) { rec.set(key, "sent"); },
    async release(key) { rec.delete(key); },
    async optedOut(email) { return optOut.has(email); },
  };
  return { store, rec, optOut };
}

test("idempotent: retries and overlapping runs send one email per traveler per flight", async () => {
  const d = dep();
  const now = d - 2 * 3600_000;
  const list = dueLeaveReminders({ ownerEmail: "o@example.com", tripId: "t1", itinerary: trip([flight], people), published: trip([flight], people) }, now);
  const { store } = memoryStore();
  const sent: string[] = [];
  const keys: string[] = [];
  const send = async (to: string, _m: unknown, key: string) => { sent.push(to); keys.push(key); await new Promise((r) => setTimeout(r, 5)); return true; };
  const [a, b] = await Promise.all([
    sendDueLeaveReminders(list, store, send, now),
    sendDueLeaveReminders(list, store, send, now + 1000),
  ]);
  assert.equal(a.sent + b.sent, 2);
  const again = await sendDueLeaveReminders(list, store, send, now + 30 * 60_000);
  assert.equal(again.sent, 0);
  assert.equal(sent.length, 2);
  assert.equal(new Set(keys).size, 2, "stable idempotency key per record");
});

test("a failed send releases the claim so the next run retries", async () => {
  const d = dep();
  const now = d - 2 * 3600_000;
  const list = dueLeaveReminders({ ownerEmail: "o@example.com", tripId: "t1", itinerary: trip([flight], [people[0]]), published: trip([flight], [people[0]]) }, now);
  const { store } = memoryStore();
  let calls = 0;
  const fail = async () => { calls++; return false; };
  const r1 = await sendDueLeaveReminders(list, store, fail, now);
  assert.equal(r1.failed, 1);
  const ok = async () => { calls++; return true; };
  const r2 = await sendDueLeaveReminders(list, store, ok, now + 1800_000);
  assert.equal(r2.sent, 1);
  const r3 = await sendDueLeaveReminders(list, store, ok, now + 3600_000);
  assert.equal(r3.sent, 0);
  assert.equal(calls, 2);
});

test("an unsubscribed address is not emailed", async () => {
  const d = dep();
  const now = d - 2 * 3600_000;
  const list = dueLeaveReminders({ ownerEmail: "o@example.com", tripId: "t1", itinerary: trip([flight], people), published: trip([flight], people) }, now);
  const { store, optOut } = memoryStore();
  optOut.add("alice@example.com");
  const sent: string[] = [];
  const r = await sendDueLeaveReminders(list, store, async (to) => { sent.push(to); return true; }, now);
  assert.deepEqual(sent, ["bob@example.com"]);
  assert.equal(r.skipped, 1);
});

test("per-run send cap defers the rest", async () => {
  const d = dep();
  const now = d - 2 * 3600_000;
  const list = dueLeaveReminders({ ownerEmail: "o@example.com", tripId: "t1", itinerary: trip([flight], people), published: trip([flight], people) }, now);
  const { store } = memoryStore();
  const r = await sendDueLeaveReminders(list, store, async () => true, now, 1);
  assert.equal(r.sent, 1);
  assert.equal(r.deferred, 1);
  const r2 = await sendDueLeaveReminders(list, store, async () => true, now, 1);
  assert.equal(r2.sent, 1);
});

test("email copy in en, es, he; Hebrew is RTL with isolated flight and route", () => {
  const d = dep();
  const [c] = dueLeaveReminders({ ownerEmail: "o@example.com", tripId: "t1", shareId: "share123", itinerary: trip([{ ...flight, confirmation: "XR4K9T" }], [people[0]]), published: trip([{ ...flight, confirmation: "XR4K9T" }], [people[0]]) }, d - 3600_000);
  const en = renderTimeToLeaveEmail(c);
  assert.equal(en.subject, "Time to leave for your flight LY 7");
  assert.match(en.html, /dir="ltr"/);
  assert.match(en.text, /6:00 PM/);
  const he = renderTimeToLeaveEmail({ ...c, recipient: { ...c.recipient, lang: "he" } } as LeaveCandidate);
  assert.match(he.html, /<div dir="rtl" lang="he"/);
  assert.match(he.subject, /^הגיע הזמן לצאת לטיסה/);
  assert.match(he.html, /<span dir="ltr" style="unicode-bidi:isolate;">JFK → TLV<\/span>/);
  assert.match(he.html, /lang=he/);
  // Root element carries the direction and language for email clients.
  assert.match(he.html, /^<!DOCTYPE html><html dir="rtl" lang="he">/);
  assert.match(en.html, /^<!DOCTYPE html><html dir="ltr" lang="en">/);
  // The gap between label and value faces the value: left padding in Hebrew, right padding in English.
  assert.match(he.html, /<td style="padding:4px 0 4px 12px;color:#555;/);
  assert.doesNotMatch(he.html, /padding:4px 12px 4px 0/);
  assert.match(en.html, /<td style="padding:4px 12px 4px 0;color:#555;/);
  // "White Glove" in the Hebrew footer is its own left-to-right run.
  assert.match(he.html, /<span dir="ltr" style="unicode-bidi:isolate;">White Glove<\/span>/);
  const es = renderTimeToLeaveEmail({ ...c, recipient: { ...c.recipient, lang: "es" } } as LeaveCandidate);
  assert.match(es.subject, /^Es hora de salir/);
});

test("native trip: cancelled only on flights, false when reinstated, liveStatus mirrors it", () => {
  const base = { title: "T", startDate: "2027-06-01", endDate: "2027-06-08", lodging: [], activities: [], updatedAt: "2027-05-01T00:00:00.000Z" };
  const none = buildNativeTripResponse({ ...base, flights: [flight] } as unknown as Itinerary, { shareId: "s", kind: "i", timeZone: "UTC" })!;
  const f0 = none.trip.items.find((i) => i.kind === "flight")!;
  assert.equal("cancelled" in f0, false);
  assert.equal("liveStatus" in none.trip, false);

  const canc = buildNativeTripResponse({ ...base, flights: [{ ...flight, cancelled: true }, { ...flight, id: "f2", flightNo: "LY 9" }] } as unknown as Itinerary, { shareId: "s", kind: "i", timeZone: "UTC" })!;
  assert.equal(canc.trip.items.find((i) => i.id === "f1")!.cancelled, true);
  assert.equal("cancelled" in canc.trip.items.find((i) => i.id === "f2")!, false);
  assert.deepEqual(canc.trip.liveStatus, { f1: { status: "Canceled", statusCode: "cancelled", updatedAt: "2027-05-01T00:00:00.000Z" } });

  const re = buildNativeTripResponse({ ...base, flights: [{ ...flight, cancelled: false }] } as unknown as Itinerary, { shareId: "s", kind: "i", timeZone: "UTC" })!;
  assert.equal(re.trip.items.find((i) => i.id === "f1")!.cancelled, false);
  assert.equal(re.trip.liveStatus!.f1.statusCode, "scheduled");

  const str = buildNativeTripResponse({ ...base, flights: [{ ...flight, cancelled: "true" }] } as unknown as Itinerary, { shareId: "s", kind: "i", timeZone: "UTC" })!;
  assert.equal("cancelled" in str.trip.items.find((i) => i.id === "f1")!, false, "only real booleans");
});

test("register reports sends without flight alerts", () => {
  assert.deepEqual([...PUSH_SENDS], ["chat", "update", "call"]);
  assert.ok(!PUSH_SENDS.includes("flight" as never) && !PUSH_SENDS.includes("changes" as never));
  const route = readFileSync("app/api/push/register/route.ts", "utf8");
  const m = route.match(/export const SERVER_PUSH_SENDS = (\[[^\]]*\]) as const;/);
  assert.ok(m, "register route declares SERVER_PUSH_SENDS");
  assert.deepEqual(JSON.parse(m![1]), [...PUSH_SENDS], "register sends the same list as PUSH_SENDS");
  assert.match(route, /sends: SERVER_PUSH_SENDS/);
});

test("no AeroDataBox guard: option c modules and live status check make no provider call", () => {
  const store = readFileSync("lib/account-store.ts", "utf8");
  const fn = store.slice(store.indexOf("export async function checkTripFlightStatus"), store.indexOf("export async function getTripAlerts"));
  assert.match(fn, /Option c: no live flight-status alerts/);
  assert.match(fn, /if \(email && tripId\) return \[\];/);
  for (const file of ["lib/time-to-leave.ts", "lib/push-sends.ts", "lib/native-trip.ts"]) {
    const src = readFileSync(file, "utf8");
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(code, /aerodatabox|rapidapi|checkFlightStatus|flight-status/i, file);
  }
  const cron = readFileSync("app/api/cron/flight-status/route.ts", "utf8");
  assert.match(cron, /runTimeToLeaveEmails\(\)/);
});

void redisLeaveStore;

test("language: the most recently updated push registration decides; none means English", async () => {
  const { localeFromRegistrations } = await import("@/lib/time-to-leave");
  assert.equal(localeFromRegistrations({}), null);
  assert.equal(localeFromRegistrations({ a: JSON.stringify({ locale: "he", updatedAt: 1 }), b: JSON.stringify({ locale: "es", updatedAt: 5 }) }), "es");
  assert.equal(localeFromRegistrations({ a: JSON.stringify({ locale: "he", updatedAt: 9 }), b: JSON.stringify({ locale: "es", updatedAt: 5 }) }), "he");
  assert.equal(localeFromRegistrations({ a: JSON.stringify({ locale: "fr", updatedAt: 1 }) }), "en");
  assert.equal(localeFromRegistrations({ a: "broken" }), null);
});
