import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { summarizeItineraryChange } from "@/data/trip-changes";
import { emptyItinerary } from "@/data/itinerary";

describe("pickup-time change", () => {
  it("names the old and new time", () => {
    const prev = emptyItinerary();
    prev.activities = [{ id: "pickup", name: "Hotel pickup", date: "2027-06-14", startTime: "09:30" } as never];
    const next = emptyItinerary();
    next.activities = [{ id: "pickup", name: "Hotel pickup", date: "2027-06-14", startTime: "10:15" } as never];
    const change = summarizeItineraryChange(prev, next);
    assert.ok(change);
    assert.match(change!.note, /09:30 → 10:15/);
    assert.match(change!.note, /Hotel pickup/);
  });
});
