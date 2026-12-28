import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { stripComputedActivityFields } from "@/lib/account-itinerary-core";
import type { Itinerary } from "@/data/itinerary";

describe("publish separation and stored activity fields", () => {
  it("snapshots the previous itinerary when a trip has no published copy yet", () => {
    const save = readFileSync("lib/account-itinerary-core.ts", "utf8");
    assert.match(save, /if \(!t\.travelerPublication\)/);
    assert.match(save, /travelerPublication = \{ itinerary: t\.itinerary/);
  });

  it("serves the published snapshot to the public share and traveler view", () => {
    const store = readFileSync("lib/account-store.ts", "utf8");
    assert.match(store, /trip\?\.travelerPublication\?\.itinerary \?\? trip\?\.itinerary/);
    assert.match(store, /withoutAttachments\(markOrganizerTraveler\(trip\.travelerPublication\?\.itinerary \?\? trip\.itinerary/);
  });

  it("stores only entered activity fields", () => {
    const itinerary = {
      title: "Lake Como",
      startDate: "2027-06-13",
      endDate: "2027-06-20",
      activities: [{
        id: "walk",
        name: "An evening walk along Bellagio's lakefront",
        date: "2027-06-14",
        startTime: "17:30",
        travelerName: "",
        arrivalTime: "17:30",
        departureTime: "19:00",
        arrivesLate: false,
        distanceFromPrev: 345,
        travelMinutesFromPrev: 11,
      }],
      flights: [],
      lodging: [],
    } as unknown as Itinerary;
    const stored = stripComputedActivityFields(itinerary).activities[0] as Record<string, unknown>;
    assert.equal(stored.startTime, "17:30");
    assert.equal(stored.name, "An evening walk along Bellagio's lakefront");
    for (const field of ["arrivalTime", "departureTime", "arrivesLate", "distanceFromPrev", "travelMinutesFromPrev", "travelerName"]) {
      assert.equal(field in stored, false, field);
    }
  });

  it("does not store an empty itinerary travelerName", () => {
    const itinerary = {
      title: "Lake Como",
      travelerName: "",
      startDate: "2027-06-13",
      endDate: "2027-06-20",
      activities: [],
      flights: [],
      lodging: [],
    } as unknown as Itinerary;
    const stored = stripComputedActivityFields(itinerary) as unknown as Record<string, unknown>;
    assert.equal("travelerName" in stored, false);
    const kept = stripComputedActivityFields({ ...itinerary, travelerName: "Dina" } as Itinerary) as unknown as Record<string, unknown>;
    assert.equal(kept.travelerName, "Dina");
  });

  it("strips empty and computed fields on import as well as owner and shared saves", () => {
    const store = readFileSync("lib/account-store.ts", "utf8");
    assert.match(store, /itinerary: \{ \.\.\.stripComputedActivityFields\(itinerary\), title: clean, updatedAt: now \}/);
    const save = readFileSync("lib/account-itinerary-core.ts", "utf8");
    assert.match(save, /stripComputedActivityFields\(itinerary\)/);
  });
});
