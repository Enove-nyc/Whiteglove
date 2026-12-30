import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { readDisplayPrefs, DEFAULT_DISPLAY_PREFS } from "../lib/display-prefs";
import { inMorningWindow } from "../lib/trip-mail-jobs";

describe("next batch 6", () => {
  it("puts a language switch in the header and the trip app", () => {
    assert.match(readFileSync("components/Navbar.tsx", "utf8"), /LanguageSwitch/);
    assert.match(readFileSync("components/companion/FamilyTripShell.tsx", "utf8"), /LanguageSwitch/);
    assert.match(readFileSync("components/LanguageSwitch.tsx", "utf8"), /data-testid="language-switch"/);
  });
  it("keeps a Fahrenheit or Celsius choice, including the default", () => {
    assert.equal(DEFAULT_DISPLAY_PREFS.temp, "auto");
    assert.equal(typeof readDisplayPrefs, "function");
    assert.match(readFileSync("components/DisplaySettings.tsx", "utf8"), /wg-temp/);
    assert.match(readFileSync("app/display/page.tsx", "utf8"), /DisplaySettings/);
  });
  it("stores home city, airport, seat and meal, and shows a profile for a code join", () => {
    const store = readFileSync("lib/traveler-profile-store.ts", "utf8");
    assert.match(store, /homeAirport/);
    assert.match(store, /seat/);
    assert.match(readFileSync("components/companion/FamilyTripShell.tsx", "utf8"), /joined-profile/);
    assert.match(readFileSync("app/api/native/v1/profile/route.ts", "utf8"), /verifyAccessToken/);
    assert.match(readFileSync("lib/native-profile.ts", "utf8"), /readTravelerProfile/);
  });
  it("links still-to-book rows to the affiliate book page", () => {
    const src = readFileSync("components/companion/FamilyTripShell.tsx", "utf8");
    assert.match(src, /bookingGapHref/);
    assert.match(readFileSync("lib/still-to-book.ts", "utf8"), /searchHref\("flights"/);
    assert.match(readFileSync("lib/still-to-book.ts", "utf8"), /searchHref\("hotels"/);
    assert.doesNotMatch(src, /duffel/i);
    assert.doesNotMatch(src, /\/book\?tab=/);
  });
  it("schedules the morning trip mail and keeps the half-hour flight cron", () => {
    const wrangler = readFileSync("wrangler.jsonc", "utf8");
    assert.match(wrangler, /\*\/30 \* \* \* \*/);
    assert.match(wrangler, /17 13 \* \* \*/);
    assert.match(readFileSync("cloudflare-entry.ts", "utf8"), /runTripMailJobs/);
    assert.equal(inMorningWindow(new Date("2026-06-13T13:17:00Z")), true);
    assert.equal(inMorningWindow(new Date("2026-06-13T09:00:00Z")), false);
  });
  it("answers the booking gate without the Next server", () => {
    assert.match(readFileSync("cloudflare-entry.ts", "utf8"), /serveLightBookingGate/);
    assert.match(readFileSync("lib/private-booking.ts", "utf8"), /bookingHmacKey/);
  });
});
