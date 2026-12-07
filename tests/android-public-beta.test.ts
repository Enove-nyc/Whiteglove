import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

const BETA = readFileSync("app/android-beta/page.tsx", "utf8");
const HOME = readFileSync("components/ItinerariesHome.tsx", "utf8");
const APP = readFileSync("app/app/page.tsx", "utf8");
const BADGE = readFileSync("components/GooglePlayBadge.tsx", "utf8");
const FOOTER = readFileSync("components/Footer.tsx", "utf8");
const ASSETLINKS = readFileSync("public/.well-known/assetlinks.json", "utf8");
const TESTING_URL = "https://play.google.com/apps/testing/com.whitegloveitineraries.family";

describe("the official Google Play badge is stored locally", () => {
  it("saves Google's official badge in public/ and uses the required alt text", () => {
    assert.equal(existsSync("public/badges/get-it-on-google-play.png"), true);
    const png = readFileSync("public/badges/get-it-on-google-play.png");
    assert.equal(png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), true);
    assert.ok(png.length > 2000, "the official badge should be a non-trivial PNG");
    assert.match(BADGE, /alt="Get it on Google Play"/);
    assert.match(BADGE, /src="\/badges\/get-it-on-google-play\.png"/);
  });
});

describe("the /android-beta page is a public Play beta path", () => {
  it("uses the canvas background and tells anyone with an Android phone how to join", () => {
    assert.match(BETA, /bg-\[#F7F4EE\]/);
    assert.match(BETA, /Get the beta on Google Play/);
    assert.match(BETA, /Anyone with an Android phone can join/);
    assert.match(BETA, /join the test/);
    assert.match(BETA, /Install the app from Google Play/);
    assert.match(BETA, /GooglePlayBadge/);
    assert.match(BETA, /ANDROID_PLAY_TESTING_URL/);
    assert.doesNotMatch(BETA, /bg-\[#faf9f6\]/);
  });
});

describe("the home-page app section offers the same public beta path", () => {
  it("puts the official Play badge and join copy in the traveler-app section", () => {
    assert.match(HOME, /GooglePlayBadge/);
    assert.match(HOME, /ANDROID_PLAY_TESTING_URL/);
    assert.match(HOME, /Anyone with an Android phone can join the public beta/);
    assert.match(HOME, /join the test on Google Play, then install the app from Play/);
    assert.match(HOME, /href="\/android-beta"/);
    assert.match(HOME, /How to join the beta/);
  });
});

describe("the /app Play link stays consistent with the public beta", () => {
  it("always offers the Play badge for the itineraries app, using the testing link until the store listing is live", () => {
    assert.match(APP, /GooglePlayBadge/);
    assert.match(APP, /itinerariesPlayUrl\(\)/);
    assert.match(APP, /itinerariesPlayStoreIsLive\(\)/);
    assert.doesNotMatch(APP, /NEXT_PUBLIC_ITINERARIES_PLAY_STORE_AVAILABLE === "1" &&/);
    assert.doesNotMatch(APP, /store\/apps\/details\?id=com\.whitegloveitineraries\.family/);
  });
});

describe("footer and Digital Asset Links", () => {
  it("points the footer at /android-beta and registers the family app with both Play certificates", () => {
    assert.match(FOOTER, /href: "\/android-beta"/);
    assert.match(FOOTER, /Get the Android beta/);
    const links = JSON.parse(ASSETLINKS);
    const family = links.find((entry) => entry.target?.package_name === "com.whitegloveitineraries.family");
    const legacy = links.find((entry) => entry.target?.package_name === "com.whitegloveitineraries.app");
    assert.ok(family, "the family package must be in Digital Asset Links");
    assert.ok(legacy, "the earlier .app package must be kept");
    assert.deepEqual(family.target.sha256_cert_fingerprints, [
      "1B:42:78:E9:FD:A6:AB:48:CA:D7:31:E8:D2:5B:BF:7B:D2:57:A8:56:55:EC:4C:52:3F:C9:F7:F1:B7:01:72:40",
      "3A:F9:8D:E9:A3:DA:39:F9:FF:3A:34:F1:DE:BF:00:B3:30:AD:2E:DC:19:E6:50:03:FF:70:12:C8:ED:8F:68:0A",
    ]);
  });
});

describe("shared testing URL", () => {
  it("is the approved open-testing join link", () => {
    const source = readFileSync("lib/android-app.ts", "utf8");
    assert.match(source, new RegExp(TESTING_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  });
});
