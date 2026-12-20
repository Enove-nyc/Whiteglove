import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { Itinerary } from "@/data/itinerary";
import { fakeTrip } from "./native-trip-fixture";
import { buildNativeTripResponse, firstName, nativeItems, safeHref } from "@/lib/native-trip";
import { etagFor, etagMatches, resolveNativeShare, type NativeShareLoaders } from "@/lib/native-trip-access";

/**
 * GET /api/native/v1/trips/{shareId} — the native app's trip payload.
 *
 * The app hides every card until its field is present, so the two things that
 * must not go wrong are (1) a viewer reading a trip they hold no code for, and
 * (2) a field arriving with made-up content. Test data below is fake.
 */

const syncedAt = "2027-02-01T00:00:00.000Z";
const build = (itin: Itinerary) => buildNativeTripResponse(itin, { shareId: "abc12345", kind: "i", timeZone: "Europe/Rome", syncedAt })!;

describe("native trip payload: basics", () => {
  it("carries the trip dates, title, zone and version", () => {
    const body = build(fakeTrip());
    assert.equal(body.apiVersion, 1);
    assert.equal(body.kind, "i");
    assert.equal(body.shareId, "abc12345");
    assert.equal(body.syncedAt, syncedAt);
    assert.equal(body.trip.title, "Test family — Rome");
    assert.equal(body.trip.startDate, "2027-03-01");
    assert.equal(body.trip.endDate, "2027-03-04");
    assert.equal(body.trip.timeZone, "Europe/Rome");
  });

  it("returns no trip at all without dates", () => {
    assert.equal(buildNativeTripResponse(fakeTrip({ startDate: "" }), { shareId: "x", kind: "i", timeZone: "UTC" }), null);
  });

  it("lists travelers by first name only, never email, phone, notes or surname", () => {
    const body = build(fakeTrip());
    assert.deepEqual(body.trip.travelers, [
      { id: "t1", firstName: "Sarah", kind: "adult", isOrganizer: false },
      { id: "t2", firstName: "Dan", kind: "child", isOrganizer: false },
    ]);
    const json = JSON.stringify(body);
    for (const secret of ["Testperson", "sarah@example.test", "555 0100", "private"]) assert.ok(!json.includes(secret), secret);
    assert.equal(firstName("someone@example.test"), "");
  });

  it("orders items by date and time, with the fields each kind really has", () => {
    const items = nativeItems(fakeTrip());
    assert.deepEqual(items.map((i) => i.id), ["f1", "l1", "a1", "a2"]);
    assert.deepEqual(items[0], {
      id: "f1", kind: "flight", title: "Delta DL 182", date: "2027-03-01", endDate: "2027-03-02",
      startTime: "17:30", endTime: "07:45", from: "JFK", to: "FCO", airline: "Delta", flightNo: "DL 182", bookedOnSite: true,
    });
    assert.equal(items[1].lat, 41.9);
    assert.equal(items[1].endDate, "2027-03-04");
  });

  it("drops unsafe links and keeps real ones", () => {
    const items = nativeItems(fakeTrip());
    assert.equal(items.find((i) => i.id === "a1")!.href, "https://example.test/tickets");
    assert.equal("href" in items.find((i) => i.id === "a2")!, false);
    assert.equal(safeHref("/relative"), undefined);
  });

  it("sends budget totals only when a budget was entered", () => {
    assert.equal("budgetTotals" in build(fakeTrip()).trip, false);
    const body = build(fakeTrip({ budget: [
      { id: "b1", label: "Hotel", currency: "EUR", estimated: 600, actual: 580.5 },
      { id: "b2", label: "Food", currency: "EUR", estimated: 200, actual: 0 },
    ] }));
    assert.deepEqual(body.trip.budgetTotals, [{ currency: "EUR", estimated: 800, actual: 580.5 }]);
  });

  it("never sends a key with an undefined or null value", () => {
    const json = JSON.stringify(build(fakeTrip()));
    assert.ok(!json.includes("null"));
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) return v.forEach(walk);
      if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { assert.notEqual(x, undefined, k); walk(x); }
    };
    walk(build(fakeTrip()));
  });
});

function loaders(over: Partial<NativeShareLoaders> = {}): NativeShareLoaders & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    wholeTrip: async (id) => { calls.push(`whole:${id}`); return id === "goodcode1" ? { ownerEmail: "owner@example.test", itinerary: fakeTrip() } : null; },
    travelerTrip: async (id, email) => { calls.push(`traveler:${id}`); return id === "travcode1" && email === "sarah@example.test" ? { ownerEmail: "owner@example.test", itinerary: fakeTrip() } : null; },
    shareKind: async (id) => { calls.push(`kind:${id}`); return id === "selfcode1" ? "self" : null; },
    isRevoked: async (id) => { calls.push(`revoked:${id}`); return id === "oldcode1"; },
    ...over,
  };
}

describe("native trip payload: access", () => {
  it("opens a whole-trip code with no sign-in and no extra reads", async () => {
    const load = loaders();
    const r = await resolveNativeShare("goodcode1", {}, load);
    assert.ok(r.ok);
    assert.equal(r.ok && r.share.kind, "i");
    assert.deepEqual(load.calls, ["whole:goodcode1"]);
  });

  it("404s an unknown code", async () => {
    assert.deepEqual(await resolveNativeShare("nosuchcode", {}, loaders()), { ok: false, status: 404, code: "not_found" });
  });

  it("404s a malformed code without touching the store", async () => {
    const load = loaders();
    assert.deepEqual(await resolveNativeShare("../../etc", {}, load), { ok: false, status: 404, code: "not_found" });
    assert.deepEqual(load.calls, []);
  });

  it("410 link_expired for a stopped or replaced link", async () => {
    assert.deepEqual(await resolveNativeShare("oldcode1", {}, loaders()), { ok: false, status: 410, code: "link_expired" });
  });

  it("401 signin_required for an owner's own self code without sign-in", async () => {
    assert.deepEqual(await resolveNativeShare("selfcode1", {}, loaders()), { ok: false, status: 401, code: "signin_required" });
  });

  it("opens a traveler's own link only for the signed-in traveler", async () => {
    assert.equal((await resolveNativeShare("travcode1", {}, loaders())).ok, false);
    const r = await resolveNativeShare("travcode1", { sessionEmail: "sarah@example.test" }, loaders());
    assert.ok(r.ok && r.share.kind === "t");
  });

  it("does not trust a bearer token yet (identity not built)", async () => {
    const r = await resolveNativeShare("travcode1", { bearer: "anything" }, loaders());
    assert.equal(r.ok, false);
  });
});

describe("native trip payload: caching", () => {
  it("has a stable ETag that changes with the trip", async () => {
    const a = await etagFor(build(fakeTrip()));
    assert.equal(a, await etagFor(build(fakeTrip())));
    assert.notEqual(a, await etagFor(build(fakeTrip({ title: "Changed" }))));
    assert.match(a, /^W\/"[0-9a-f]{24}"$/);
    assert.ok(etagMatches(`"x", ${a}`, a));
    assert.ok(!etagMatches(null, a));
  });

  it("the route is no-store, rate limited, and leaves syncedAt out of the ETag", () => {
    const src = readFileSync("app/api/native/v1/trips/[shareId]/route.ts", "utf8");
    assert.match(src, /private, no-store, max-age=0/);
    assert.match(src, /rateLimit\(/);
    assert.match(src, /syncedAt: undefined/);
    assert.match(src, /status: 304/);
  });
});
