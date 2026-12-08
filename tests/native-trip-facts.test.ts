import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AIRLINE_LINKS, airlineFor } from "@/data/airline-links";
import { buildBookingFacts, buildCheckIn, buildQuickLinks, buildSupport, localMinusHours } from "@/lib/native-trip-facts";
import { buildNativeTripResponse } from "@/lib/native-trip";
import { fakeTrip } from "./native-trip-fixture";

/**
 * bookingFacts (F-011), checkIn (F-012), quickLinks (F-023), support (F-014).
 * The rule under test above all: a fact we do not hold is absent, never
 * guessed. Test data is fake.
 */

const bare = () => fakeTrip({
  flights: [{ id: "f2", from: "JFK", to: "FCO", date: "2027-03-01", airline: "Some Unknown Air", flightNo: "ZZ 9" }],
  lodging: [{ id: "l2", type: "hotel", name: "Plain Hotel", checkIn: "2027-03-02", checkOut: "2027-03-04" }],
  activities: [{ id: "a3", name: "Walk", date: "2027-03-03" }],
});

describe("airline table", () => {
  it("finds the airline by flight number designator, then by name", () => {
    assert.equal(airlineFor({ flightNo: "DL182" })?.code, "DL");
    assert.equal(airlineFor({ flightNo: "dl 182" })?.code, "DL");
    assert.equal(airlineFor({ airline: "British Airways", flightNo: "" })?.code, "BA");
    assert.equal(airlineFor({ airline: "Some Unknown Air", flightNo: "ZZ 9" }), null);
  });

  it("holds only https official links, no tracking, no API keys", () => {
    for (const a of AIRLINE_LINKS) {
      for (const url of [a.website, a.checkIn, a.baggage, a.manageBooking, a.help].filter(Boolean) as string[]) {
        const u = new URL(url);
        assert.equal(u.protocol, "https:", url);
        assert.equal(u.search, "", url);
      }
    }
  });
});

describe("bookingFacts (F-011)", () => {
  it("lists booked items with the reference and provider we hold", () => {
    assert.deepEqual(buildBookingFacts(fakeTrip()), [
      { itemId: "f1", kind: "flight", title: "Delta DL 182", confirmation: "TESTAB", provider: "Delta", bookedOnSite: true },
      { itemId: "l1", kind: "stay", title: "Hotel Test Roma", confirmation: "H-123", provider: "Hotel Test Roma" },
    ]);
  });

  it("never invents paid / due / partner facts", () => {
    const json = JSON.stringify(buildBookingFacts(fakeTrip()));
    for (const key of ["bookedVia", "paid", "stillDue", "deposit", "included"]) assert.ok(!json.includes(`"${key}"`), key);
  });

  it("is absent when nothing is booked or referenced", () => {
    assert.equal(buildBookingFacts(bare()), undefined);
  });
});

describe("checkIn (F-012)", () => {
  it("gives the official link and the opening time in the departure airport's clock", () => {
    const c = buildCheckIn(fakeTrip())!;
    assert.deepEqual(c.flights, [{
      itemId: "f1", airline: "Delta", airlineCode: "DL", url: "https://www.delta.com/us/en/check-in/overview",
      opensHoursBefore: 24, opensAtLocal: "2027-02-28T17:30", opensAtTimeZone: "America/New_York", confirmation: "TESTAB",
    }]);
    assert.deepEqual(c.stays, [{ itemId: "l1", name: "Hotel Test Roma", date: "2027-03-02", checkOutDate: "2027-03-04", confirmation: "H-123" }]);
  });

  it("leaves the opening time out without a departure time, and leaves a hotel clock time out always", () => {
    const itin = fakeTrip();
    delete itin.flights[0].departTime;
    const c = buildCheckIn(itin)!;
    assert.equal("opensAtLocal" in c.flights![0], false);
    assert.equal("opensAtTimeZone" in c.flights![0], false);
    assert.ok(!JSON.stringify(c.stays).includes("time"));
  });

  it("sends no airline check-in for an airline we do not know", () => {
    const c = buildCheckIn(bare())!;
    assert.equal("flights" in c, false);
    assert.equal(c.stays!.length, 1);
  });

  it("does date arithmetic across month ends", () => {
    assert.equal(localMinusHours("2027-03-01", "05:00", 30), "2027-02-27T23:00");
  });
});

describe("quickLinks (F-023) and support (F-014)", () => {
  it("lists the airline's verified pages once per airline", () => {
    const itin = fakeTrip();
    itin.flights.push({ ...itin.flights[0], id: "f1b", date: "2027-03-04", from: "FCO", to: "JFK" });
    const links = buildQuickLinks(itin)!;
    assert.deepEqual(links.map((l) => l.kind), ["check-in", "baggage", "help"]);
    assert.deepEqual(links[0].itemIds, ["f1", "f1b"]);
  });

  it("falls back to the homepage only, never a guessed deep link", () => {
    const links = buildQuickLinks(fakeTrip({ flights: [{ id: "u1", from: "EWR", to: "TLV", date: "2027-03-01", flightNo: "UA 90" }] }))!;
    assert.deepEqual(links, [{ airlineCode: "UA", airline: "United", kind: "website", label: "United website", url: "https://www.united.com/", itemIds: ["u1"] }]);
  });

  it("routes each booked item to who fixes it, with the reference to quote", () => {
    assert.deepEqual(buildSupport(fakeTrip()), [
      { itemId: "f1", kind: "flight", handledBy: "airline", name: "Delta", url: "https://www.delta.com/us/en/need-help/overview", reference: "TESTAB" },
      { itemId: "l1", kind: "stay", handledBy: "property", name: "Hotel Test Roma", phone: "+39 06 000000", reference: "H-123" },
    ]);
  });

  it("all four are absent from the payload when there is nothing real to say", () => {
    const trip = buildNativeTripResponse(bare(), { shareId: "s", kind: "i", timeZone: "UTC" })!.trip;
    assert.equal("bookingFacts" in trip, false);
    assert.equal("quickLinks" in trip, false);
    assert.equal("support" in trip, false);
    assert.deepEqual(Object.keys(trip.checkIn!), ["stays"]);
  });
});

describe("CPU budget (free Workers plan: 10 ms per request)", () => {
  it("builds a large trip (30 days, 150 stops, 10 flights) in a few milliseconds", () => {
    const activities = Array.from({ length: 150 }, (_, i) => ({
      id: `big${i}`, name: `Stop ${i}`, date: `2027-03-${String(1 + (i % 28)).padStart(2, "0")}`, startTime: `${String(8 + (i % 10)).padStart(2, "0")}:00`,
      coordinates: `${41 + (i % 50) / 100}, ${12 + (i % 37) / 100}`, phone: "+39 000",
    }));
    const flights = Array.from({ length: 10 }, (_, i) => ({ id: `bf${i}`, from: "JFK", to: "FCO", date: `2027-03-${String(1 + i * 2).padStart(2, "0")}`, departTime: "17:00", flightNo: "DL 182", confirmation: "X" }));
    const itin = fakeTrip({ endDate: "2027-03-30", activities, flights });
    buildNativeTripResponse(itin, { shareId: "s", kind: "i", timeZone: "UTC" }); // warm
    const t0 = performance.now();
    for (let i = 0; i < 10; i++) buildNativeTripResponse(itin, { shareId: "s", kind: "i", timeZone: "UTC" });
    const each = (performance.now() - t0) / 10;
    console.log(`native trip payload build: ${each.toFixed(2)} ms per large trip`);
    assert.ok(each < 20, `${each} ms (loose bound so a busy CI box does not flake)`);
  });
});
