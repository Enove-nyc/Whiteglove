import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildNativeTrip, buildNativeTripResponse } from "@/lib/native-trip";
import { cityFromAddress } from "@/lib/native-trip-days";
import { localIso, localIsoAt, utcOffsetMinutes, wallToUtcMs, zoneForAirport } from "@/lib/native-trip-zones";
import { fakeTrip } from "./native-trip-fixture";

/**
 * F-035 (days, tonightStay, tomorrowPreview, nextItem) and F-039 (zones).
 * The rule above all: what we cannot derive is ABSENT, never guessed.
 * Fake data; the clock is always passed in.
 */

const SHARE = "abc12345";
const at = (iso: string) => new Date(iso);
const build = (itin = fakeTrip(), now = at("2027-02-20T12:00:00Z")) =>
  buildNativeTripResponse(itin, { shareId: SHARE, kind: "i", timeZone: "UTC", now, syncedAt: "2027-02-20T12:00:00.000Z" })!.trip;

describe("zone helpers", () => {
  it("finds airport zones from our own table, and nothing for an unknown airport", () => {
    assert.equal(zoneForAirport("JFK"), "America/New_York");
    assert.equal(zoneForAirport("jfk"), "America/New_York");
    assert.equal(zoneForAirport("Rome (FCO)"), "Europe/Rome");
    assert.equal(zoneForAirport("QQQ"), undefined);
    assert.equal(zoneForAirport(""), undefined);
    assert.equal(zoneForAirport(undefined), undefined);
  });

  it("knows the offset on the date, daylight saving included", () => {
    assert.equal(localIso("Europe/Rome", "2027-03-27", "12:00"), "2027-03-27T12:00:00+01:00");
    assert.equal(localIso("Europe/Rome", "2027-03-28", "12:00"), "2027-03-28T12:00:00+02:00");
    assert.equal(localIso("America/New_York", "2027-03-13", "10:00"), "2027-03-13T10:00:00-05:00");
    assert.equal(localIso("America/New_York", "2027-03-14", "10:00"), "2027-03-14T10:00:00-04:00");
    assert.equal(localIso("Asia/Kolkata", "2027-06-01", "08:15"), "2027-06-01T08:15:00+05:30");
    assert.equal(localIso("Asia/Jerusalem", "2027-01-10", "00:00"), "2027-01-10T00:00:00+02:00");
  });

  it("round-trips a wall time through the instant", () => {
    const ms = wallToUtcMs("Europe/Rome", "2027-03-03", "09:00")!;
    assert.equal(new Date(ms).toISOString(), "2027-03-03T08:00:00.000Z");
    assert.equal(localIsoAt("Europe/Rome", ms)?.iso, "2027-03-03T09:00:00+01:00");
    assert.equal(utcOffsetMinutes("Asia/Tokyo", ms), 540);
  });

  it("refuses a bad zone, date or clock instead of guessing", () => {
    assert.equal(localIso("Mars/Base", "2027-03-03", "09:00"), undefined);
    assert.equal(localIso(undefined, "2027-03-03", "09:00"), undefined);
    assert.equal(localIso("Europe/Rome", "03/03/2027", "09:00"), undefined);
    assert.equal(localIso("Europe/Rome", "2027-03-03", "9am"), undefined);
  });
});

describe("item zones (F-039)", () => {
  it("gives each item the zone of where it starts, with local start/end and the offset", () => {
    const items = build().items;
    const flight = items.find((i) => i.id === "f1")!;
    assert.equal(flight.timeZone, "America/New_York");
    assert.equal(flight.endTimeZone, "Europe/Rome");
    assert.equal(flight.startLocal, "2027-03-01T17:30:00-05:00");
    assert.equal(flight.endLocal, "2027-03-02T07:45:00+01:00");
    const stay = items.find((i) => i.id === "l1")!;
    assert.equal(stay.timeZone, "Europe/Rome");
    assert.equal("startLocal" in stay, false, "a stay holds no clock time");
    assert.equal("endLocal" in stay, false);
    const walk = items.find((i) => i.id === "a1")!;
    assert.equal(walk.timeZone, "Europe/Rome");
    assert.equal(walk.startLocal, "2027-03-03T09:00:00+01:00");
    assert.equal(walk.endLocal, "2027-03-03T11:00:00+01:00");
    assert.equal(new Date(walk.startLocal!).toISOString(), "2027-03-03T08:00:00.000Z");
  });

  it("leaves out every zone field it cannot derive", () => {
    const items = build().items;
    const noCoords = items.find((i) => i.id === "a2")!;
    for (const k of ["timeZone", "startLocal", "endLocal", "endTimeZone"]) assert.equal(k in noCoords, false, k);
    const unknownAirport = fakeTrip({ flights: [{ id: "fx", from: "QQQ", to: "FCO", date: "2027-03-01", departTime: "10:00", arriveTime: "12:00" }] });
    const f = build(unknownAirport).items.find((i) => i.id === "fx")!;
    assert.equal("timeZone" in f, false);
    assert.equal("startLocal" in f, false, "no zone, no offset: never a guessed one");
    assert.equal(f.endTimeZone, "Europe/Rome");
    assert.equal(f.endLocal, "2027-03-01T12:00:00+01:00");
  });

  it("puts the offset change on the right side of a daylight-saving date", () => {
    const itin = fakeTrip({ startDate: "2027-03-27", endDate: "2027-03-29", activities: [
      { id: "x1", name: "Before", coordinates: "41.8902, 12.4922", date: "2027-03-27", startTime: "10:00" },
      { id: "x2", name: "After", coordinates: "41.8902, 12.4922", date: "2027-03-28", startTime: "10:00" },
    ], flights: [], lodging: [] });
    const [a, b] = build(itin).items;
    assert.equal(a.startLocal, "2027-03-27T10:00:00+01:00");
    assert.equal(b.startLocal, "2027-03-28T10:00:00+02:00");
  });

  it("an activity that ends after midnight rolls to the next date", () => {
    const itin = fakeTrip({ activities: [{ id: "n1", name: "Night tour", coordinates: "41.8902, 12.4922", date: "2027-03-03", startTime: "23:00", durationMins: 120 }], flights: [], lodging: [] });
    assert.equal(build(itin).items[0].endLocal, "2027-03-04T01:00:00+01:00");
  });
});

describe("days (F-035 / F-039)", () => {
  it("gives each day its city, country and zone, and marks the zone change on the day it happens", () => {
    const days = build().days!;
    assert.deepEqual(days.map((d) => d.date), ["2027-03-01", "2027-03-02", "2027-03-03"]);
    const [d1, d2, d3] = days;
    assert.equal(d1.timeZone, "America/New_York");
    assert.equal(d1.city, "New York");
    assert.equal(d1.country, "USA");
    assert.equal("timeZoneChange" in d1, false, "no previous day to change from");
    assert.equal(d2.timeZone, "Europe/Rome");
    assert.equal(d2.city, "Rome");
    assert.equal(d2.country, "Italy");
    assert.deepEqual(d2.timeZoneChange, { from: "America/New_York", to: "Europe/Rome", offsetChangeMinutes: 360, itemId: "f1" });
    assert.equal(d3.timeZone, "Europe/Rome");
    assert.equal("timeZoneChange" in d3, false, "same zone as yesterday");
  });

  it("flying home the other way is a negative change on the arrival day", () => {
    const itin = fakeTrip({
      startDate: "2027-03-02", endDate: "2027-03-04",
      flights: [{ id: "h1", from: "FCO", to: "JFK", date: "2027-03-04", departTime: "10:00", arriveTime: "14:00" }],
      lodging: [{ id: "l1", type: "hotel", name: "Hotel Test Roma", address: "Via Finta 1, Rome", coordinates: "41.9000, 12.4900", checkIn: "2027-03-02", checkOut: "2027-03-04" }],
      activities: [],
    });
    const days = build(itin).days!;
    const last = days[days.length - 1];
    assert.equal(last.date, "2027-03-04");
    assert.equal(last.timeZone, "America/New_York");
    assert.equal(last.timeZoneChange?.offsetChangeMinutes, -360);
    assert.equal(last.timeZoneChange?.itemId, "h1");
  });

  it("does not mark a change between two zones that read the same clock", () => {
    const itin = fakeTrip({ startDate: "2027-05-01", endDate: "2027-05-02", flights: [], lodging: [], activities: [
      { id: "r", name: "Rome", coordinates: "41.8902, 12.4922", date: "2027-05-01", startTime: "10:00" },
      { id: "p", name: "Paris", coordinates: "48.8584, 2.2945", date: "2027-05-02", startTime: "10:00" },
    ] });
    const days = build(itin).days!;
    assert.equal(days[0].timeZone, "Europe/Rome");
    assert.equal(days[1].timeZone, "Europe/Paris");
    assert.equal("timeZoneChange" in days[1], false);
  });

  it("marks a change without a flight id when no single flight explains it", () => {
    const itin = fakeTrip({ startDate: "2027-05-01", endDate: "2027-05-02", flights: [], lodging: [], activities: [
      { id: "r", name: "Rome", coordinates: "41.8902, 12.4922", date: "2027-05-01", startTime: "10:00" },
      { id: "t", name: "Tokyo", coordinates: "35.6586, 139.7454", date: "2027-05-02", startTime: "10:00" },
    ] });
    const change = build(itin).days![1].timeZoneChange!;
    assert.equal(change.to, "Asia/Tokyo");
    assert.equal(change.offsetChangeMinutes, 420);
    assert.equal("itemId" in change, false);
  });

  it("takes the zone of the last event of a day that crosses zones", () => {
    const itin = fakeTrip({ startDate: "2027-03-02", endDate: "2027-03-02", lodging: [], activities: [], flights: [
      { id: "s", from: "JFK", to: "BOS", date: "2027-03-02", departTime: "07:00", arriveTime: "08:15" },
      { id: "u", from: "BOS", to: "LHR", date: "2027-03-02", departTime: "20:00", arriveTime: "07:30", arriveDate: "2027-03-03" },
    ] });
    assert.equal(build(itin).days![0].timeZone, "America/New_York");
  });

  it("omits a day's zone when two zones meet and the order is not known", () => {
    const itin = fakeTrip({ startDate: "2027-03-02", endDate: "2027-03-02", lodging: [], flights: [], activities: [
      { id: "r", name: "Rome", coordinates: "41.8902, 12.4922", date: "2027-03-02" },
      { id: "p", name: "Tokyo", coordinates: "35.6586, 139.7454", date: "2027-03-02" },
    ] });
    const days = build(itin).days;
    assert.equal(days, undefined);
  });

  it("omits city, country and zone when nothing real is known (only the tomorrow hint remains)", () => {
    const itin = fakeTrip({
      flights: [{ id: "fx", from: "QQQ", to: "ZZZ", date: "2027-03-01" }],
      lodging: [], activities: [{ id: "w", name: "Walk", address: "Somewhere", date: "2027-03-02" }],
    });
    const trip = build(itin);
    assert.deepEqual(trip.days, [{ date: "2027-03-01", tomorrowPreview: { itemId: "w", kind: "activity", title: "Walk" } }]);
    assert.equal("nextItem" in trip, false);
    assert.equal("homeTimeZone" in trip, false);
  });

  it("takes a country from the activities when no city is known, only if they agree", () => {
    const base = { startDate: "2027-03-02", endDate: "2027-03-02", flights: [], lodging: [] };
    const one = build(fakeTrip({ ...base, activities: [{ id: "c1", name: "A", date: "2027-03-02", country: "Italy" }, { id: "c2", name: "B", date: "2027-03-02", country: "Italy" }] })).days![0];
    assert.equal(one.country, "Italy");
    assert.equal("city" in one, false);
    const two = build(fakeTrip({ ...base, activities: [{ id: "c1", name: "A", date: "2027-03-02", country: "Italy" }, { id: "c2", name: "B", date: "2027-03-02", country: "France" }] })).days;
    assert.equal(two, undefined);
  });

  it("reads a city from an address only when the whole piece is a city we know and it is near the stop", () => {
    assert.deepEqual(cityFromAddress("Via Finta 1, 00184 Rome, Italy", { lat: 41.9, lng: 12.49 }), { city: "Rome", country: "Italy" });
    assert.equal(cityFromAddress("1 Rome St, Springfield"), undefined);
    assert.equal(cityFromAddress("Main St, Rome, GA 30161", { lat: 34.25, lng: -85.16 }), undefined, "Rome, Georgia is not Rome, Italy");
    assert.equal(cityFromAddress(undefined), undefined);
    assert.equal(cityFromAddress("   "), undefined);
  });
});

describe("tonightStay (F-035)", () => {
  const twoStays = () => fakeTrip({
    startDate: "2027-03-02", endDate: "2027-03-07", flights: [], activities: [],
    lodging: [
      { id: "s1", type: "hotel", name: "First Inn", address: "Via Uno 1, Rome", coordinates: "41.9000, 12.4900", checkIn: "2027-03-02", checkOut: "2027-03-04", confirmation: "ABC123" },
      { id: "s2", type: "hotel", name: "Second Inn", address: "Rue Deux 2, Paris", checkIn: "2027-03-04", checkOut: "2027-03-06" },
      { id: "s3", type: "overnight-transit", name: "Night train", checkIn: "2027-03-06", checkOut: "2027-03-07" },
    ],
  });
  const stays = (itin = twoStays()) => Object.fromEntries(build(itin).days!.map((d) => [d.date, d.tonightStay]));

  it("is the stay that covers that night: check-in day yes, check-out day no", () => {
    const s = stays();
    assert.equal(s["2027-03-02"]?.itemId, "s1");
    assert.equal(s["2027-03-03"]?.itemId, "s1");
    assert.equal(s["2027-03-04"]?.itemId, "s2", "check-out morning of one stay is the check-in of the next");
    assert.equal(s["2027-03-05"]?.itemId, "s2");
    assert.equal(s["2027-03-06"], undefined, "an overnight train is not a lodging");
    assert.equal(s["2027-03-07"], undefined);
  });

  it("carries name, address, check-in/out, confirmation, and a map link", () => {
    assert.deepEqual(stays()["2027-03-02"], {
      itemId: "s1", name: "First Inn", address: "Via Uno 1, Rome", checkIn: "2027-03-02", checkOut: "2027-03-04", confirmation: "ABC123",
      mapUrl: "https://www.google.com/maps/search/?api=1&query=41.9%2C12.49", lat: 41.9, lng: 12.49, timeZone: "Europe/Rome",
    });
  });

  it("falls back to name + address for the map link, and leaves fields out when missing", () => {
    const second = stays()["2027-03-04"]!;
    assert.equal(second.mapUrl, "https://www.google.com/maps/search/?api=1&query=Second%20Inn%2C%20Rue%20Deux%202%2C%20Paris");
    for (const k of ["confirmation", "lat", "lng", "timeZone", "phone"]) assert.equal(k in second, false, k);
    const bare = stays(fakeTrip({ startDate: "2027-03-02", endDate: "2027-03-03", flights: [], activities: [], lodging: [{ id: "b", type: "hotel", name: "Bare", checkIn: "2027-03-02", checkOut: "2027-03-03" }] }))["2027-03-02"]!;
    assert.deepEqual(bare, { itemId: "b", name: "Bare", checkIn: "2027-03-02", checkOut: "2027-03-03" });
  });

  it("covers every night of a long overnight stay and ignores nights outside it", () => {
    const itin = fakeTrip({ startDate: "2027-03-01", endDate: "2027-03-10", flights: [], activities: [], lodging: [{ id: "long", type: "hotel", name: "Long", coordinates: "41.9, 12.49", checkIn: "2027-03-03", checkOut: "2027-03-08" }] });
    const nights = build(itin).days!.filter((d) => d.tonightStay).map((d) => d.date);
    assert.deepEqual(nights, ["2027-03-03", "2027-03-04", "2027-03-05", "2027-03-06", "2027-03-07"]);
  });
});

describe("tomorrowPreview (F-035)", () => {
  it("is the first flight or activity of the next day, and never a stay", () => {
    const days = build().days!;
    const d2 = days.find((d) => d.date === "2027-03-02")!;
    assert.deepEqual(d2.tomorrowPreview, { itemId: "a1", kind: "activity", title: "Colosseum", startTime: "09:00", startLocal: "2027-03-03T09:00:00+01:00", timeZone: "Europe/Rome" });
    const d1 = days.find((d) => d.date === "2027-03-01")!;
    assert.equal("tomorrowPreview" in d1, false, "tomorrow only has a check-in");
  });

  it("is absent on the last day", () => {
    const days = build().days!;
    assert.equal("tomorrowPreview" in days[days.length - 1], false);
  });
});

describe("nextItem (F-035)", () => {
  const clean = () => fakeTrip({ activities: [{ id: "a1", name: "Colosseum", coordinates: "41.8902, 12.4922", date: "2027-03-03", startTime: "09:00", durationMins: 120, address: "Piazza del Colosseo, Rome" }] });

  it("is the first timed item still ahead of the injected clock", () => {
    const before = build(clean(), at("2027-02-20T12:00:00Z")).nextItem!;
    assert.equal(before.id, "f1");
    assert.equal(before.kind, "flight");
    assert.equal(before.startLocal, "2027-03-01T17:30:00-05:00");
    assert.equal(before.timeZone, "America/New_York");
    assert.equal(before.endLocal, "2027-03-02T07:45:00+01:00");
    assert.equal(before.endTimeZone, "Europe/Rome");
    assert.equal(before.from, "JFK");
    assert.equal(before.to, "FCO");
    assert.equal(before.deepLink, "https://www.whitegloveitineraries.com/i/abc12345/app");
    const landed = build(clean(), at("2027-03-02T10:00:00Z")).nextItem!;
    assert.equal(landed.id, "a1");
    assert.equal(landed.startLocal, "2027-03-03T09:00:00+01:00");
    assert.equal(landed.address, "Piazza del Colosseo, Rome");
  });

  it("switches exactly at the start instant", () => {
    const start = Date.parse("2027-03-01T22:30:00Z");
    assert.equal(build(clean(), new Date(start)).nextItem?.id, "f1");
    assert.equal(build(clean(), new Date(start + 1)).nextItem?.id, "a1");
  });

  it("is absent once everything has started", () => {
    assert.equal("nextItem" in build(clean(), at("2027-04-01T00:00:00Z")), false);
  });

  it("uses the traveler's own link kind in the deep link", () => {
    const body = buildNativeTripResponse(clean(), { shareId: "tt99", kind: "t", timeZone: "UTC", now: at("2027-02-20T00:00:00Z") })!;
    assert.equal(body.trip.nextItem?.deepLink, "https://www.whitegloveitineraries.com/t/tt99/app");
  });

  it("says nothing when a timed item with no known zone could be the earlier one", () => {
    // fakeTrip's a2 is timed 14:00 with no coordinates; a1 is 09:00 Rome the same day.
    assert.equal("nextItem" in build(fakeTrip(), at("2027-03-02T10:00:00Z")), false);
    // …but an unplaced item that is certainly later changes nothing.
    const later = fakeTrip({ activities: [
      { id: "a1", name: "Colosseum", coordinates: "41.8902, 12.4922", date: "2027-03-03", startTime: "09:00" },
      { id: "a9", name: "Far later", date: "2027-04-20", startTime: "09:00" },
    ] });
    assert.equal(build(later, at("2027-03-02T10:00:00Z")).nextItem?.id, "a1");
  });

  it("never offers a stay, an untimed activity, or an item with no zone", () => {
    const itin = fakeTrip({ flights: [], lodging: [{ id: "l1", type: "hotel", name: "H", coordinates: "41.9, 12.49", checkIn: "2027-03-02", checkOut: "2027-03-04" }], activities: [{ id: "u", name: "Free time", coordinates: "41.9, 12.49", date: "2027-03-03" }] });
    assert.equal("nextItem" in build(itin), false);
  });

  it("does not send gate, terminal or lastChecked, which the trip data does not hold", () => {
    const next = build(clean()).nextItem!;
    for (const k of ["gate", "terminal", "lastChecked"]) assert.equal(k in next, false, k);
  });

  it("is chosen across zones by real time, not by the wall clock", () => {
    // 10:00 in Tokyo on Mar 3 is 01:00Z; 08:00 in Rome the same date is 07:00Z. Wall-clock order would say Rome first.
    const itin = fakeTrip({ startDate: "2027-03-03", endDate: "2027-03-03", flights: [], lodging: [], activities: [
      { id: "rome", name: "Rome", coordinates: "41.8902, 12.4922", date: "2027-03-03", startTime: "08:00" },
      { id: "tokyo", name: "Tokyo", coordinates: "35.6586, 139.7454", date: "2027-03-03", startTime: "10:00" },
    ] });
    assert.equal(build(itin, at("2027-03-02T20:00:00Z")).nextItem?.id, "tokyo");
  });
});

describe("homeTimeZone and the payload", () => {
  const opts = { shareId: SHARE, kind: "i" as const, timeZone: "UTC", now: at("2027-02-20T00:00:00Z") };
  it("is sent only when given and real", () => {
    assert.equal(buildNativeTripResponse(fakeTrip(), { ...opts, homeTimeZone: "America/New_York" })!.trip.homeTimeZone, "America/New_York");
    assert.equal("homeTimeZone" in buildNativeTripResponse(fakeTrip(), { ...opts, homeTimeZone: "Mars/Base" })!.trip, false);
    assert.equal("homeTimeZone" in buildNativeTripResponse(fakeTrip(), opts)!.trip, false);
  });

  it("never sends a null or an empty array for a missing field", () => {
    const json = JSON.stringify(build(fakeTrip({ flights: [{ id: "fx", from: "QQQ", to: "ZZZ", date: "2027-03-01", departTime: "10:00" }] })));
    assert.ok(!json.includes("null"));
    assert.ok(!json.includes("[]"));
  });

  it("builds without a share id for callers that only want the trip (no nextItem)", () => {
    const trip = buildNativeTrip(fakeTrip())!;
    assert.equal("nextItem" in trip, false);
    assert.ok(trip.days);
  });

  it("stays quick on a long trip", () => {
    const activities = Array.from({ length: 120 }, (_, i) => ({ id: `x${i}`, name: `Stop ${i}`, coordinates: `${41.8 + i / 1000}, 12.49`, date: `2027-03-${String(1 + (i % 28)).padStart(2, "0")}`, startTime: "09:00" }));
    const itin = fakeTrip({ startDate: "2027-03-01", endDate: "2027-03-28", activities });
    build(itin); // warm the formatters
    const t0 = performance.now();
    for (let i = 0; i < 10; i++) build(itin);
    const per = (performance.now() - t0) / 10;
    assert.ok(per < 50, `${per.toFixed(1)} ms per build of 120 items`);
  });
});
