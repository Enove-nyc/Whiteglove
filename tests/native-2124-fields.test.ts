import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildNativeTripResponse } from "@/lib/native-trip";
import { fakeTrip } from "./native-trip-fixture";

describe("native trip optional photo and cancellation fields", () => {
  it("adds coverPhotoUrl and a shared hotel photoUrl, and skips private photos", () => {
    const trip = fakeTrip();
    trip.coverPhoto = { id: "cover1", kind: "photo", name: "cover.jpg", contentType: "image/jpeg", bytes: 10, addedAt: "2027-01-01T00:00:00.000Z" };
    const lodging = trip.lodging?.[0];
    assert.ok(lodging);
    lodging.attachments = [
      { id: "private-photo", kind: "photo", name: "private.jpg", contentType: "image/jpeg", bytes: 10, addedAt: "2027-01-01T00:00:00.000Z" },
      { id: "hotel1", kind: "photo", name: "hotel.jpg", contentType: "image/jpeg", bytes: 10, addedAt: "2027-01-01T00:00:00.000Z", shared: true },
    ];
    lodging.freeCancelUntil = "2027-02-20";
    const body = buildNativeTripResponse(trip, { shareId: "abc12345", kind: "i", timeZone: "Europe/Rome", syncedAt: "2027-02-01T00:00:00.000Z" })!;
    assert.equal(body.trip.coverPhotoUrl, "/api/trip-file/abc12345?id=cover1");
    const stay = body.trip.items.find((item) => item.kind === "stay");
    assert.equal(stay?.photoUrl, "/api/trip-file/abc12345?id=hotel1");
    assert.equal(stay?.freeCancelUntil, "2027-02-20");
  });

  it("omits a cover that is explicitly not shared", () => {
    const trip = fakeTrip();
    trip.coverPhoto = { id: "cover1", kind: "photo", name: "cover.jpg", contentType: "image/jpeg", bytes: 10, addedAt: "2027-01-01T00:00:00.000Z", shared: false };
    const body = buildNativeTripResponse(trip, { shareId: "abc12345", kind: "i", timeZone: "UTC" })!;
    assert.equal(body.trip.coverPhotoUrl, undefined);
  });

  it("adds member photoUrl only for a shared member photo", () => {
    const trip = fakeTrip();
    const traveler = trip.travelers?.[0] as { attachments?: unknown[] } | undefined;
    assert.ok(traveler);
    traveler.attachments = [{ id: "face1", kind: "photo", name: "face.jpg", contentType: "image/jpeg", bytes: 10, addedAt: "2027-01-01T00:00:00.000Z", shared: true }];
    const body = buildNativeTripResponse(trip, { shareId: "abc12345", kind: "i", timeZone: "UTC" })!;
    assert.equal(body.trip.travelers[0]?.photoUrl, "/api/trip-file/abc12345?id=face1");
  });
});
