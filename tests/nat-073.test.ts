import assert from "node:assert/strict";
import test from "node:test";
import { buildNativeTripResponse, nativeTravelers, travelerIsOrganizer } from "@/lib/native-trip";
import type { Itinerary } from "@/data/itinerary";

const itin = {
  title: "QA",
  startDate: "2027-06-13",
  endDate: "2027-06-20",
  travelers: [
    { id: "t1", name: "Avraham Owner", email: "Owner@example.com" },
    { id: "t2", name: "Dina Preview", email: "dina@example.com" },
  ],
} as unknown as Itinerary;

test("NAT-073: each native traveler carries isOrganizer", () => {
  const list = nativeTravelers(itin, "owner@example.com");
  assert.deepEqual(list.map((t) => [t.id, t.isOrganizer]), [["t1", true], ["t2", false]]);
  assert.equal(travelerIsOrganizer({ id: "organizer" }), true);
  assert.equal(travelerIsOrganizer({ id: "t2", email: "owner@example.com" }, null), false);
});

test("NAT-073: the native trip payload marks the organizer", () => {
  const body = buildNativeTripResponse(itin, { shareId: "share123456", kind: "i", timeZone: "UTC", ownerEmail: "owner@example.com" });
  assert.ok(body);
  assert.equal(body!.trip.travelers.find((t) => t.id === "t1")?.isOrganizer, true);
  assert.equal(body!.trip.travelers.find((t) => t.id === "t2")?.isOrganizer, false);
});

test("NAT-073: a targeted call to the organizer is rejected with 400", async () => {
  const src = await import("node:fs").then((fs) => fs.readFileSync("lib/trip-call-route.ts", "utf8"));
  assert.match(src, /organizer_not_callable/);
  assert.match(src, /targetsOrganizer\(member\.group, body\.to\)/);
  assert.match(src, /status: 400|400\)/);
});
