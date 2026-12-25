import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDays, type Itinerary } from "../data/itinerary";
import { itineraryToCompanionTrip } from "../lib/companion-trip";

function trip(flights: Itinerary["flights"]): Itinerary {
  return {
    title: "Lake",
    startDate: "2027-06-13",
    endDate: "2027-06-15",
    flights,
    lodging: [],
    activities: [],
  } as Itinerary;
}

test("a next-day connection stays on its own departure date, after the overnight arrival", () => {
  const itin = trip([
    { id: "out", from: "New York (JFK)", to: "Milan (MXP)", date: "2027-06-13", departTime: "18:30", arriveTime: "08:45", arriveDate: "2027-06-14" },
    { id: "conn", from: "Milan (MXP)", to: "Rome (FCO)", date: "2027-06-14", departTime: "11:00", arriveTime: "12:10" },
  ]);
  const companion = itineraryToCompanionTrip(itin, buildDays(itin), { today: "2027-06-13" });
  const day13 = companion.days.find((d) => d.date === "2027-06-13")!;
  const day14 = companion.days.find((d) => d.date === "2027-06-14")!;
  assert.equal(day13.items.some((i) => i.title.includes("Milan (MXP) → Rome")), false);
  assert.equal(day13.items.some((i) => i.title.includes("New York (JFK) → Milan")), true);
  const titles = day14.items.map((i) => i.title);
  const land = titles.findIndex((t) => t.startsWith("Land at Milan"));
  const conn = titles.findIndex((t) => t.includes("Milan (MXP) → Rome"));
  assert.ok(land >= 0, titles.join(" | "));
  assert.ok(conn > land, titles.join(" | "));
  assert.equal(day14.items[conn].layoverMinutes, 135);
});

test("a connection across midnight uses absolute local times", () => {
  const itin = trip([
    { id: "a", from: "New York (JFK)", to: "Milan (MXP)", date: "2027-06-13", departTime: "12:00", arriveTime: "23:30" },
    { id: "b", from: "Milan (MXP)", to: "Rome (FCO)", date: "2027-06-14", departTime: "01:10", arriveTime: "02:20" },
  ]);
  const companion = itineraryToCompanionTrip(itin, buildDays(itin), { today: "2027-06-13" });
  const day14 = companion.days.find((d) => d.date === "2027-06-14")!;
  const conn = day14.items.find((i) => i.title.includes("Milan (MXP) → Rome"));
  assert.ok(conn, day14.items.map((i) => i.title).join(" | "));
  assert.equal(conn!.layoverMinutes, 100);
});

test("a same-day connection across time zones uses absolute time", () => {
  const itin = trip([
    { id: "a", from: "London (LHR)", to: "New York (JFK)", date: "2027-06-14", departTime: "08:00", arriveTime: "11:00" },
    { id: "b", from: "New York (JFK)", to: "Miami (MIA)", date: "2027-06-14", departTime: "13:30", arriveTime: "16:30" },
  ]);
  const companion = itineraryToCompanionTrip(itin, buildDays(itin), { today: "2027-06-13" });
  const day = companion.days.find((d) => d.date === "2027-06-14")!;
  const conn = day.items.find((i) => i.title.includes("New York (JFK) → Miami"));
  assert.ok(conn, day.items.map((i) => i.title).join(" | "));
  assert.equal(conn!.layoverMinutes, 150);
  const first = day.items.findIndex((i) => i.title.includes("London (LHR) → New York"));
  const second = day.items.findIndex((i) => i.title.includes("New York (JFK) → Miami"));
  assert.ok(first >= 0 && second > first, day.items.map((i) => i.title).join(" | "));
});
