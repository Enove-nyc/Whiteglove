import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { isolateLatin, localizeTitle, zoneName } from "@/lib/trip-wallet-copy";
import AndroidAppStatus from "@/components/AndroidAppStatus";
import { ANDROID_PLAY_STORE_URL } from "@/lib/android-app";
import { ITINERARIES_DESCRIPTION, ITINERARIES_TITLE } from "@/lib/itineraries-discovery";

const FSI = "\u2068", PDI = "\u2069";

describe("batch 205e: time zone names", () => {
  it("names zones in plain words in English, like Spanish and Hebrew", () => {
    assert.equal(zoneName("America/New_York", "en"), "Eastern Time");
    assert.equal(zoneName("Europe/Rome", "en"), "Central European Time");
    assert.match(zoneName("America/New_York", "es"), /orient/i);
    assert.match(zoneName("America/New_York", "he"), /המזרחי/);
  });
  it("never shows a raw id or an offset, and names UTC in every language", () => {
    for (const lang of ["en", "es", "he"] as const) {
      for (const z of ["America/New_York", "Europe/Rome", "Asia/Tokyo", "Pacific/Auckland", "America/Argentina/Buenos_Aires"]) {
        assert.doesNotMatch(zoneName(z, lang), /\/|GMT|UTC/, z + " " + lang);
      }
      for (const z of ["UTC", "Etc/UTC", "GMT", "Etc/GMT"]) {
        assert.doesNotMatch(zoneName(z, lang), /GMT|\d/, z + " " + lang);
      }
    }
    assert.equal(zoneName("UTC", "en"), "UTC");
    assert.equal(zoneName("Etc/UTC", "he"), "שעון אוניברסלי");
    assert.equal(zoneName("UTC", "es"), "hora universal");
  });
  it("uses the friendly name in the day header and the next-up card", () => {
    const src = readFileSync("components/companion/FamilyTripShell.tsx", "utf8");
    assert.doesNotMatch(src, /timeZone\.replaceAll/);
  });
});

describe("batch 205e: Hebrew Latin runs", () => {
  it("isolates Latin text with apostrophes, & and brackets inside Hebrew", () => {
    assert.equal(isolateLatin("מלון Place d'Armes, 78000 Versailles", "he"), "מלון " + FSI + "Place d'Armes, 78000 Versailles" + PDI);
    assert.equal(isolateLatin("כותרת [TEST] Paris & Rome", "he"), "כותרת " + FSI + "[TEST] Paris & Rome" + PDI);
    assert.equal(isolateLatin("נחיתה בMilan (MXP)", "he"), "נחיתה ב" + FSI + "Milan (MXP)" + PDI);
  });
  it("leaves Latin-only text, English and Spanish unchanged", () => {
    assert.equal(isolateLatin("Place d'Armes, Versailles", "he"), "Place d'Armes, Versailles");
    assert.equal(isolateLatin("מלון Place d'Armes", "en"), "מלון Place d'Armes");
    assert.equal(isolateLatin("Hotel d'Armes y más", "es"), "Hotel d'Armes y más");
  });
  it("isolates a Latin hotel name in a Hebrew check-in title", () => {
    assert.ok(localizeTitle("Check in · Ben & Jerry's", "he").includes(FSI + "Ben & Jerry's" + PDI));
  });
});

describe("batch 205e: stay detail shows its place once", () => {
  it("hides the line under the title when the Where row repeats it", () => {
    const src = readFileSync("components/companion/CompanionApp.tsx", "utf8");
    assert.match(src, /!\(act\.place && actRows\.some\(r => r\.value === act\.place\)\)/);
  });
});

describe("batch 205e: Google Play button and homepage wording", () => {
  it("shows a Get it on Google Play button to the listing", () => {
    const html = renderToStaticMarkup(createElement(AndroidAppStatus));
    assert.match(html, /Get it on Google Play/);
    assert.ok(html.includes('href="' + ANDROID_PLAY_STORE_URL + '"'));
    assert.doesNotMatch(html, /coming soon|beta|testing/i);
  });
  it("redirects /android-beta permanently to Google Play", () => {
    const src = readFileSync("middleware.ts", "utf8");
    assert.match(src, /pathname === "\/android-beta"\) \{\s*return NextResponse\.redirect\(ANDROID_PLAY_STORE_URL, 301\)/);
  });
  it("drops the planner title and any beta or coming soon wording", () => {
    assert.doesNotMatch(ITINERARIES_TITLE + " " + ITINERARIES_DESCRIPTION, /planner|coming soon|beta/i);
    for (const f of ["components/AndroidAppStatus.tsx", "components/ItinerariesHome.tsx", "lib/itineraries-discovery.ts"]) {
      assert.doesNotMatch(readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, ""), /coming soon|\bbeta\b/i, f);
    }
  });
});
