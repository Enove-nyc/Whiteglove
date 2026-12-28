import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildDays } from "@/data/itinerary";
import { SAMPLE_ITINERARY } from "@/data/sample-itinerary";
import { itineraryToCompanionTrip } from "@/lib/companion-trip";
import { buildNativeTripResponse } from "@/lib/native-trip";
import { localizeTravelLeg, travelLegLabel } from "@/lib/travel-method";

describe("travel leg labels match the method", () => {
  it("labels a ferry leg Ferry, not On foot, in en, es and he", () => {
    const text = "≈43 min by ferry from A hotel on the lakefront in Bellagio";
    assert.equal(travelLegLabel("ferry", text, "en"), "Ferry");
    assert.equal(travelLegLabel("ferry", text, "es"), "Ferry");
    assert.equal(travelLegLabel("ferry", text, "he"), "מעבורת");
    assert.equal(travelLegLabel("walk", "≈11 min walking from the last stop", "en"), "On foot");
    assert.equal(travelLegLabel(undefined, text, "en"), "Ferry");
  });

  it("translates the ferry wording in the leg text", () => {
    const text = "≈43 min by ferry from A hotel on the lakefront in Bellagio";
    assert.match(localizeTravelLeg(text, "es"), /en ferri/);
    assert.match(localizeTravelLeg(text, "he"), /במעבורת/);
    assert.equal(localizeTravelLeg(text, "en"), "about 43 min by ferry from A hotel on the lakefront in Bellagio");
    assert.match(localizeTravelLeg(text, "es"), /unos 43 min/);
    assert.match(localizeTravelLeg(text, "es"), /un hotel frente al lago en Bellagio/);
    assert.match(localizeTravelLeg(text, "he"), /כ־43/);
    assert.match(localizeTravelLeg(text, "he"), /מלון על חוף האגם/);
    assert.doesNotMatch(localizeTravelLeg(text, "he"), /≈/);
    assert.doesNotMatch(localizeTravelLeg(text, "es"), /≈/);
  });

  it("keeps every Lake Como companion leg label aligned with the native travelMethod", () => {
    const companion = itineraryToCompanionTrip(SAMPLE_ITINERARY, buildDays(SAMPLE_ITINERARY), { today: "2027-06-13" });
    const native = buildNativeTripResponse(SAMPLE_ITINERARY, {
      shareId: "12345678",
      kind: "i",
      timeZone: "Europe/Rome",
      now: new Date("2026-12-28T12:00:00Z"),
      syncedAt: "2026-12-28T12:00:00.000Z",
    })!.trip;
    const byTitle = new Map(native.items.map((item) => [item.title, item]));
    const checked: string[] = [];
    for (const day of companion.days) {
      for (const item of day.items) {
        if (!item.walk) continue;
        const match = byTitle.get(item.title);
        if (!match?.travelMethod || match.travelMethod === "unknown") continue;
        assert.equal(item.travelMethod, match.travelMethod, item.title);
        const label = travelLegLabel(item.travelMethod, item.walk, "en");
        if (match.travelMethod === "ferry") assert.equal(label, "Ferry", item.title);
        if (match.travelMethod === "walk") assert.equal(label, "On foot", item.title);
        if (match.travelLegs?.[0]) assert.equal(match.travelLegs[0].method, match.travelMethod, item.title);
        checked.push(`${item.title}:${match.travelMethod}`);
      }
    }
    assert.ok(checked.some((row) => row.includes("Como, and the funicular up to Brunate:ferry")), checked.join(" | "));
    assert.ok(checked.some((row) => row.endsWith(":walk")), checked.join(" | "));
  });
});
