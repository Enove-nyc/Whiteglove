import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Itinerary } from "@/data/itinerary";
import { buildTripMap, routeLinkUrl, STOPS_PER_LINK } from "@/lib/native-trip-map";
import { buildNativeTripResponse } from "@/lib/native-trip";
import { fakeTrip } from "./native-trip-fixture";

/**
 * F-032 / F-033 map block. Pins only where we already hold coordinates (no
 * geocoding), and Google Maps directions links of start + at most 9 stops,
 * split at flights and on long days. Test data is fake.
 */

const params = (url: string) => new URL(url).searchParams;

describe("native trip map: stops", () => {
  it("pins stays and activities with coordinates and airports from our table, and nothing else", () => {
    const map = buildTripMap(fakeTrip())!;
    const ids = map.stops.map((s) => s.id);
    assert.ok(ids.includes("f1@2027-03-01:dep"));
    assert.ok(ids.includes("f1@2027-03-02:arr"));
    assert.ok(ids.includes("l1@2027-03-02"));
    assert.ok(ids.includes("a1@2027-03-03"));
    assert.ok(!map.stops.some((s) => s.itemId === "a2"), "no coordinates → no pin, never geocoded");
    const jfk = map.stops.find((s) => s.id === "f1@2027-03-01:dep")!;
    assert.deepEqual({ kind: jfk.kind, lat: jfk.lat, lng: jfk.lng, day: jfk.day, order: jfk.order }, { kind: "airport", lat: 40.6413, lng: -73.7781, day: "2027-03-01", order: 0 });
  });

  it("orders a day's stops: where you woke, the plan by time, where you sleep", () => {
    const map = buildTripMap(fakeTrip())!;
    const day3 = map.stops.filter((s) => s.day === "2027-03-03");
    assert.deepEqual(day3.map((s) => [s.itemId, s.order]), [["l1", 0], ["a1", 1]]);
  });

  it("is left off entirely when nothing has coordinates", () => {
    const itin = fakeTrip({ flights: [{ id: "f9", from: "ZZZ", to: "QQQ", date: "2027-03-01" }], lodging: [], activities: [{ id: "x", name: "Walk", date: "2027-03-02" }] });
    assert.equal(buildTripMap(itin), undefined);
    assert.equal("map" in buildNativeTripResponse(itin, { shareId: "s", kind: "i", timeZone: "UTC" })!.trip, false);
  });

  it("ignores out-of-range coordinates", () => {
    const itin = fakeTrip({ flights: [], lodging: [], activities: [{ id: "bad", name: "Bad", date: "2027-03-02", coordinates: "200, 400" }] });
    assert.equal(buildTripMap(itin), undefined);
  });
});

describe("native trip map: route links (F-032)", () => {
  it("routes hotel → stop → hotel with exact coordinates and no API key", () => {
    const map = buildTripMap(fakeTrip())!;
    const link = map.routeLinks!.find((l) => l.day === "2027-03-03")!;
    assert.deepEqual(link.stopIds, ["l1@2027-03-03", "a1@2027-03-03", "l1@2027-03-03"]);
    const p = params(link.url);
    assert.ok(link.url.startsWith("https://www.google.com/maps/dir/?api=1"));
    assert.equal(p.get("origin"), "41.9,12.49");
    assert.equal(p.get("waypoints"), "41.8902,12.4922");
    assert.equal(p.get("destination"), "41.9,12.49");
    assert.ok(!/key=/.test(link.url));
  });

  it("never routes across a flight", () => {
    const map = buildTripMap(fakeTrip())!;
    for (const link of map.routeLinks ?? []) {
      const has = (id: string) => link.stopIds.includes(id);
      assert.ok(!(has("f1@2027-03-01:dep") && has("f1@2027-03-02:arr")));
    }
    const arrival = map.routeLinks!.find((l) => l.day === "2027-03-02")!;
    assert.deepEqual(arrival.stopIds, ["f1@2027-03-02:arr", "l1@2027-03-02"]);
  });

  it("splits a long day into links of start + 9 stops, each starting where the last ended", () => {
    const activities = Array.from({ length: 22 }, (_, i) => ({
      id: `s${i}`, name: `Stop ${i}`, date: "2027-03-02", startTime: `${String(8 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`,
      coordinates: `${41 + i / 100}, ${12 + i / 100}`,
    }));
    const map = buildTripMap(fakeTrip({ flights: [], lodging: [], activities } as Partial<Itinerary>))!;
    const links = map.routeLinks!;
    assert.equal(links.length, 3);
    assert.deepEqual(links.map((l) => l.stopIds.length), [10, 10, 4]);
    assert.deepEqual(links.map((l) => l.part), [1, 2, 3]);
    for (let i = 1; i < links.length; i++) assert.equal(links[i].stopIds[0], links[i - 1].stopIds.at(-1));
    for (const l of links) {
      assert.ok(l.stopIds.length <= STOPS_PER_LINK);
      assert.ok((params(l.url).get("waypoints")?.split("|").length ?? 0) <= 8);
      assert.ok(l.url.length < 2048);
    }
  });

  it("sends no route links for a day with a single located spot", () => {
    const itin = fakeTrip({ flights: [], lodging: [], activities: [{ id: "one", name: "One", date: "2027-03-02", coordinates: "41.9, 12.5" }] });
    const map = buildTripMap(itin)!;
    assert.equal(map.stops.length, 1);
    assert.equal("routeLinks" in map, false);
  });

  it("builds the URL in Google's documented shape", () => {
    assert.equal(routeLinkUrl([{ lat: 1, lng: 2 }, { lat: 3, lng: 4 }]), "https://www.google.com/maps/dir/?api=1&origin=1%2C2&destination=3%2C4");
  });
});
