import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { snapshotItemRef } from "@/lib/chat-item-ref";
import { emptyItinerary } from "@/data/itinerary";

describe("chat itemRef snapshot", () => {
  it("fills day, title and time from a stop on the trip", () => {
    const itin = emptyItinerary();
    itin.startDate = "2027-06-13";
    itin.activities = [{ id: "stop-1", name: "Villa del Balbianello", date: "2027-06-16", startTime: "9:30" } as never];
    assert.deepEqual(snapshotItemRef(itin, "stop-1"), {
      itemId: "stop-1",
      day: 4,
      title: "Villa del Balbianello",
      time: "09:30",
    });
  });

  it("returns null when the stop is not on the trip", () => {
    const itin = emptyItinerary();
    assert.equal(snapshotItemRef(itin, "missing"), null);
  });
});
