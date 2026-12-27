import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { NativeItem, NativeTraveler, NativeTrip } from "@/types/native-api";

describe("native payload fields from this round", () => {
  it("accepts optional cover, member photo, hotel photo and free-cancel fields", () => {
    const traveler: NativeTraveler = { id: "t1", firstName: "Sarah", isOrganizer: false, photoUrl: "/api/trip-file/abc12345?id=face1" };
    const stay: NativeItem = { id: "s1", kind: "stay", title: "Hotel", date: "2027-03-01", photoUrl: "/api/trip-file/abc12345?id=hotel1", freeCancelUntil: "2027-02-20" };
    const trip: Pick<NativeTrip, "coverPhotoUrl" | "travelers" | "items"> = {
      coverPhotoUrl: "/api/trip-file/abc12345?id=cover1",
      travelers: [traveler],
      items: [stay],
    };
    assert.equal(trip.coverPhotoUrl, "/api/trip-file/abc12345?id=cover1");
    assert.equal(trip.travelers[0]?.photoUrl, "/api/trip-file/abc12345?id=face1");
    assert.equal(trip.items[0]?.photoUrl, "/api/trip-file/abc12345?id=hotel1");
    assert.equal(trip.items[0]?.freeCancelUntil, "2027-02-20");
  });
});
