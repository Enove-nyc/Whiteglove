import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

/**
 * The trip app's palette (WGI App Builder): canvas #F7F4EE, cards #FFFDFC, navy
 * #15204A / #1F2E5C, brass #C6A15B. The Itinerary, Chat and Wallet screens, the
 * app's home and settings, and the Android beta page use them and no stray
 * off-palette background; the manifest colors, assetlinks.json and the beta link
 * stay as they were.
 */
const SCREENS = [
  "components/companion/CompanionApp.tsx",
  "components/companion/FamilyTripShell.tsx",
  "components/companion/TripGroupChat.tsx",
  "components/companion/PersonalTravelWallet.tsx",
  "components/companion/PersonalPackingChecklist.tsx",
  "components/companion/AppCodeEntry.tsx",
  "components/companion/AppUtilityHeader.tsx",
  "components/companion/TravelDocumentPreview.tsx",
  "components/companion/CompanionSettings.tsx",
  "app/app/page.tsx",
  "app/app/settings/page.tsx",
];

describe("the app screens use the brand palette", () => {
  for (const file of SCREENS) {
    it(file, () => {
      const source = readFileSync(file, "utf8");
      assert.doesNotMatch(source, /#FAF8F3|#f5f6f9|#faf9f6/i, "the old canvas colors are gone");
      assert.doesNotMatch(source, /background: "#ffffff"|bg-\[#ffffff\]|\bbg-white(?![/\w\-\[])/, "cards are #FFFDFC, not pure white");
      assert.doesNotMatch(source, /#e8c985/i, "the brass is #C6A15B");
    });
  }
  it("the canvas, card and brass colors are the ones in use", () => {
    const companion = readFileSync("components/companion/CompanionApp.tsx", "utf8");
    assert.match(companion, /#F7F4EE/);
    assert.match(companion, /#FFFDFC/);
    assert.match(companion, /#C6A15B/);
    assert.match(companion, /#15204A/);
    assert.match(companion, /#1F2E5C/);
    assert.match(readFileSync("app/app/page.tsx", "utf8"), /bg-\[#F7F4EE\]/);
    assert.match(readFileSync("components/companion/FamilyTripShell.tsx", "utf8"), /bg-\[#F7F4EE\]/);
  });
});

describe("the Android beta page", () => {
  const page = readFileSync("app/android-beta/page.tsx", "utf8");
  it("sits on the canvas", () => {
    assert.match(page, /bg-\[#F7F4EE\]/);
    assert.doesNotMatch(page, /#faf9f6/i);
  });
  it("still links to the same Google Play beta", () => {
    assert.match(page, /const betaUrl = "https:\/\/play\.google\.com\/apps\/testing\/com\.whitegloveitineraries\.family";/);
  });
});

describe("what was deliberately left alone", () => {
  it("the manifest keeps its own colors", () => {
    const manifest = readFileSync("app/manifest.ts", "utf8");
    assert.doesNotMatch(manifest, /F7F4EE|FFFDFC/i);
  });
  it("assetlinks.json is not touched by the palette", () => {
    for (const path of ["public/.well-known/assetlinks.json", "app/.well-known/assetlinks.json/route.ts"]) {
      if (existsSync(path)) assert.doesNotMatch(readFileSync(path, "utf8"), /F7F4EE|FFFDFC|C6A15B/i, path);
    }
  });
});
