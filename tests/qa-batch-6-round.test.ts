import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { SAMPLE_ITINERARY } from "../data/sample-itinerary";
import { buildDays } from "../data/itinerary";
import { itineraryToCompanionTrip } from "../lib/companion-trip";
import type { CompanionDay } from "../data/companion-demo";
import { bookingGapHref, bookingGapLabel, findBookingGaps } from "../lib/still-to-book";
import { formatSiteDate, formatSiteMonthYear, siteWeekdayInitials } from "../lib/site-dates";
import { translateDynamicPublicText } from "../lib/public-lang-copy";
import { serveLightUnauth } from "../lib/light-unauth";
import { maskEmail, runTripMailJobs } from "../lib/trip-mail-jobs";
import { weatherKind, WEATHER_LABEL } from "../lib/weather-symbol";

describe("batch 6 QA round", () => {
  it("does not splice and into a leftover English sentence", () => {
    assert.equal(translateDynamicPublicText("Your trip, messages and wallet, together in one place.", "es"), null);
    assert.equal(translateDynamicPublicText("Your trip, messages and wallet, together in one place.", "he"), null);
  });

  it("lists no still-to-book gaps on the Lake Como sample", () => {
    const trip = itineraryToCompanionTrip(SAMPLE_ITINERARY, buildDays(SAMPLE_ITINERARY), { today: "2027-06-13" });
    assert.deepEqual(findBookingGaps(trip.days).map((gap) => bookingGapLabel(gap)), []);
  });

  it("flags a missing hotel by city and prefills the search", () => {
    const days = [
      { date: "2027-06-13", dow: "Sun", dom: "13", short: "Fly out", name: "Out", items: [{ time: "18:30", title: "New York (JFK) → Milan (MXP)", place: "New York (JFK) → Milan (MXP)", kind: "travel" as const, note: "", event: { kind: "flight" as const, id: "out" } }] },
      { date: "2027-06-14", dow: "Mon", dom: "14", short: "Bellagio", name: "Lake", items: [{ time: "10:00", title: "Walk", place: "Varenna, Lake Como", kind: "sight" as const, note: "" }] },
      { date: "2027-06-15", dow: "Tue", dom: "15", short: "Home", name: "Home", items: [{ time: "12:00", title: "Milan (MXP) → New York (JFK)", place: "Milan (MXP) → New York (JFK)", kind: "travel" as const, note: "", event: { kind: "flight" as const, id: "home" } }] },
    ];
    const gaps = findBookingGaps(days as CompanionDay[], "Bellagio");
    assert.equal(gaps.length, 1);
    assert.equal(gaps[0]?.kind, "hotel");
    assert.equal(gaps[0]?.stop, "Varenna");
    assert.match(bookingGapHref(gaps[0]!), /\/find\/hotels\?/);
    assert.match(bookingGapHref(gaps[0]!), /destination=Varenna/);
    assert.match(bookingGapHref(gaps[0]!), /depart=2027-06-1[34]/);
    assert.equal(bookingGapLabel(gaps[0]!, "es"), "Hotel · Varenna");
    assert.equal(bookingGapLabel(gaps[0]!, "he"), "מלון · Varenna");
  });

  it("formats calendar dates with Intl in Spanish and Hebrew", () => {
    assert.match(formatSiteMonthYear(2026, 11, "es"), /diciembre/i);
    assert.match(formatSiteMonthYear(2026, 11, "he"), /דצמבר/);
    assert.match(formatSiteDate("2027-01-15", "es"), /vie/i);
    assert.doesNotMatch(formatSiteDate("2027-01-15", "es"), /\bFri\b/);
    assert.equal(siteWeekdayInitials("en").length, 7);
    assert.notEqual(siteWeekdayInitials("he")[0], "S");
  });

  it("answers unauthenticated profile and airport-lead before Next", async () => {
    process.env.WGI_TRAVELER_CODES = "1";
    const profile = serveLightUnauth(new Request("https://www.whitegloveitineraries.com/api/native/v1/profile"));
    assert.equal(profile?.status, 401);
    const lead = serveLightUnauth(new Request("https://www.whitegloveitineraries.com/api/trip-group/airport-lead?code=abcdefghijkl"));
    assert.equal(lead?.status, 401);
  });

  it("maps weather symbols to a kind and never keeps the raw code", () => {
    assert.equal(weatherKind("clearsky_day"), "sun");
    assert.equal(weatherKind("partlycloudy_night"), "partly");
    assert.equal(weatherKind("rainshowers_day"), "rain");
    assert.equal(weatherKind("heavysnow"), "snow");
    assert.equal(WEATHER_LABEL.es.sun, "Despejado");
    assert.equal(WEATHER_LABEL.he.rain, "גשם");
    assert.doesNotMatch(readFileSync("components/companion/DayForecast.tsx", "utf8"), /replaceAll\("_", " "\)/);
  });
  it("shows the forecast on the family schedule and prefills Ask AI without auto-send", () => {
    assert.match(readFileSync("components/companion/FamilyTripShell.tsx", "utf8"), /<DayForecast /);
    assert.match(readFileSync("components/companion/CompanionApp.tsx", "utf8"), /\/assistant\?prefill=/);
    assert.match(readFileSync("components/TravelAssistantBox.tsx", "utf8"), /if \(!autoAsk\)/);
    assert.match(readFileSync("components/companion/FamilyTripShell.tsx", "utf8"), /Missing tickets or confirmations/);
  });

  it("masks dry-run recipients and keeps each stay on its own key", async () => {
    assert.equal(maskEmail("guest@example.com"), "g***@example.com");
    const src = readFileSync("lib/trip-mail-jobs.ts", "utf8");
    assert.match(src, /stayKey/);
    assert.match(src, /cancel:" \+ email \+ ":" \+ \(trip\.id \|\| "trip"\) \+ ":" \+ stayId/);
    const calls: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = String(init?.body ?? "");
      calls.push(body);
      if (body.includes("SCAN")) return Response.json({ result: ["0", ["white-glove:account-data:guest@example.com"]] });
      if (body.includes("GET")) {
        return Response.json({
          result: JSON.stringify({
            trips: [{
              id: "trip-1",
              itinerary: {
                lodging: [
                  { id: "stay-a", name: "Hotel A", freeCancelUntil: "2026-06-14" },
                  { id: "stay-b", name: "Hotel B", freeCancelUntil: "2026-06-14" },
                ],
              },
            }],
          }),
        });
      }
      return Response.json({ result: "OK" });
    }) as typeof fetch;
    process.env.UPSTASH_REDIS_REST_URL = "https://redis.example";
    process.env.UPSTASH_REDIS_REST_TOKEN = "token";
    try {
      const dry = await runTripMailJobs(new Date("2026-06-13T10:00:00Z"), { dryRun: true });
      assert.equal(dry.dryRun, true);
      assert.equal(dry.cancel, 2);
      assert.equal(dry.wouldSend?.length, 2);
      assert.ok(dry.wouldSend?.every((row) => row.to === "g***@example.com"));
      assert.equal(calls.some((body) => body.includes("SET") && body.includes("trip-mail:cancel")), false);
    } finally {
      globalThis.fetch = original;
    }
  });
});
