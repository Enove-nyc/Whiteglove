import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SAMPLE_ITINERARIES, shiftItinerary } from "../data/sample-itineraries";

const rome = SAMPLE_ITINERARIES.find((sample) => sample.slug === "three-days-in-rome")!.itinerary;
const vatican = (trip: typeof rome) => trip.activities.find((stop) => /Vatican Museums/.test(stop.name))!;
const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();

describe("Rome template and the Vatican Museums", () => {
  it("moves the Vatican day off a closed Sunday", () => {
    // 2027-05-01 is a Saturday, so the second day is Sunday 2027-05-02.
    const moved = shiftItinerary(rome, "2027-05-01");
    assert.notEqual(weekday(vatican(moved).date), 0);
    assert.ok(moved.activities.some((stop) => stop.name === "St Peter's Basilica" && stop.date === vatican(moved).date));
  });

  it("keeps the Vatican Museums on the last Sunday of the month, when they are open", () => {
    // 2027-05-29 is a Saturday, so the second day is Sunday 2027-05-30, the last Sunday of May.
    const moved = shiftItinerary(rome, "2027-05-29");
    assert.equal(vatican(moved).date, "2027-05-30");
  });

  it("leaves a weekday Vatican visit where the template put it", () => {
    const moved = shiftItinerary(rome, "2030-01-10");
    assert.equal(vatican(moved).date, "2030-01-11");
  });
});
