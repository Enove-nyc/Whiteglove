import test from "node:test";
import assert from "node:assert/strict";
import { emptyItinerary } from "../data/itinerary-empty";
import { addUnknownDay, applyKnownDates, startDatesUnknown } from "../lib/dates-unknown";

test("dates unknown plans as Day 1 and Day 2, then converts to real dates", () => {
  const started = startDatesUnknown(emptyItinerary(), "Lake trip");
  assert.equal(started.datesUnknown, true);
  assert.equal(started.title, "Lake trip");
  assert.equal(started.startDate, "2000-01-01");
  const two = addUnknownDay(started);
  assert.equal(two.endDate, "2000-01-02");
  const withItem = {
    ...two,
    activities: [{ id: "a1", name: "Walk", date: "2000-01-02", time: "10:00" } as never],
  };
  const dated = applyKnownDates(withItem, "2027-06-13", "2027-06-14");
  assert.equal(dated.datesUnknown, false);
  assert.equal(dated.startDate, "2027-06-13");
  assert.equal(dated.endDate, "2027-06-14");
  assert.equal(dated.activities[0].date, "2027-06-14");
});
