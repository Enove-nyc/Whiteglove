import { test } from "node:test";
import assert from "node:assert/strict";
import { isGrowthEvent, isGrowthPublicPath, trafficSource } from "../lib/growth-events";
import { SAMPLE_ITINERARIES, shiftItinerary } from "../data/sample-itineraries";

test("growth analytics use fixed anonymous traffic categories", () => {
  const site = "https://www.whitegloveitineraries.com";
  assert.equal(trafficSource("https://www.google.com/search?q=private", site, false), "source_search");
  assert.equal(trafficSource("https://instagram.com/p/private", site, false), "source_social");
  assert.equal(trafficSource("", site, true), "source_shared");
  assert.equal(trafficSource("", site, false), "source_direct");
  assert.equal(isGrowthEvent("customer@example.test"), false);
  for (const path of ["/i/private-code/app", "/t/private-code/app", "/admin/accounts", "/account"]) assert.equal(isGrowthPublicPath(path), false);
  assert.equal(isGrowthPublicPath("/sample-itineraries/seven-days-in-italy"), true);
});

test("new templates have the promised day count and preserve every lodging and activity date", () => {
  for (const [slug, days] of [["three-days-in-paris", 3], ["seven-days-in-italy", 7], ["five-days-in-switzerland", 5]] as const) {
    const sample = SAMPLE_ITINERARIES.find(s => s.slug === slug)!;
    assert.ok(sample);
    assert.equal(new Set(sample.itinerary.activities.map(a => a.date)).size, days);
    assert.equal((Date.parse(sample.itinerary.endDate) - Date.parse(sample.itinerary.startDate)) / 86_400_000 + 1, days);
    const shifted = shiftItinerary(sample.itinerary, "2030-01-01");
    assert.equal(shifted.startDate, "2030-01-01");
    assert.equal(shifted.endDate, `2030-01-0${days}`);
    assert.equal(shifted.lodging.length, sample.itinerary.lodging.length);
    assert.equal(shifted.activities.length, sample.itinerary.activities.length);
  }
});
