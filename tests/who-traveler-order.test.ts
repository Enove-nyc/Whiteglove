import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { orderWhoTravelers, type TripMember } from "@/lib/traveler-identity";

// "Who are you?" lists travelers in a fixed order, whatever order the members were read in.
const m = (id: string, travelerId: string | null, name: string, createdAt: string, status: TripMember["status"] = "active") => ({ id, travelerId, name, createdAt, status });
const trip = [{ id: "t1" }, { id: "t2" }, { id: "t3" }];
const dina = m("m-dina", "t1", "Dina Cohen", "2026-12-01T10:00:00Z");
const moshe = m("m-moshe", "t2", "Moshe Levi", "2026-12-01T10:00:00Z");
const avi = m("m-avi", "t3", "Avi Katz", "2026-12-02T10:00:00Z");
const organizer = m("m-org", null, "Trip organizer", "2026-12-01T09:00:00Z");
const removed = m("m-gone", "t2", "Gone Person", "2026-12-01T10:00:00Z", "revoked");

describe("Who are you? traveler order", () => {
  it("follows the trip's traveler list, the same from any input order", () => {
    const inputs = [
      [moshe, dina, avi, organizer],
      [avi, organizer, moshe, dina],
      [organizer, dina, avi, moshe],
      [dina, moshe, organizer, avi],
    ];
    for (const input of inputs) assert.deepEqual(orderWhoTravelers(input, trip).map((x) => x.name), ["Dina Cohen", "Moshe Levi", "Avi Katz"]);
  });
  it("travelers not on the trip's list come after it, by creation, then name, then id", () => {
    const late = m("m-late", "t9", "Late One", "2026-12-03T10:00:00Z");
    const same = m("m-b", "t8", "Late One", "2026-12-03T10:00:00Z");
    const early = m("m-early", "t7", "Zed Early", "2026-12-02T12:00:00Z");
    assert.deepEqual(orderWhoTravelers([same, late, moshe, early, dina], trip).map((x) => x.id), ["m-dina", "m-moshe", "m-early", "m-b", "m-late"]);
    assert.deepEqual(orderWhoTravelers([late, early, same, dina, moshe], trip).map((x) => x.id), ["m-dina", "m-moshe", "m-early", "m-b", "m-late"]);
  });
  it("leaves out the organizer and travelers who are no longer active, and does not change the input", () => {
    const input = [removed, organizer, moshe, dina];
    const copy = [...input];
    assert.deepEqual(orderWhoTravelers(input, trip).map((x) => x.id), ["m-dina", "m-moshe"]);
    assert.deepEqual(input, copy);
  });
});
