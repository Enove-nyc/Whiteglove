import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

const BETA = readFileSync("app/android-beta/page.tsx", "utf8");
const HOME = readFileSync("components/ItinerariesHome.tsx", "utf8");
const APP = readFileSync("app/app/page.tsx", "utf8");
const BADGE = readFileSync("components/GooglePlayBadge.tsx", "utf8");
const CTA = readFileSync("components/AndroidBetaCta.tsx", "utf8");
const FOOTER = readFileSync("components/Footer.tsx", "utf8");
const LAYOUT = readFileSync("app/layout.tsx", "utf8");
const CSS = readFileSync("app/globals.css", "utf8");
const ASSETLINKS = readFileSync("public/.well-known/assetlinks.json", "utf8");
const ANDROID_APP = readFileSync("lib/android-app.ts", "utf8");
const TESTING_URL = "https://play.google.com/apps/testing/com.whitegloveitineraries.family";
const STORE_URL = "https://play.google.com/store/apps/details?id=com.whitegloveitineraries.family";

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
  it("uses the canvas background and does not imply the beta is already on the open track", () => {
    assert.match(BETA, /bg-\[#F7F4EE\]/);
    assert.match(BETA, /Join the Android beta/);
    assert.match(BETA, /Open testing is opening soon/);
    assert.match(BETA, /Anyone with an Android phone can join/);
    assert.match(BETA, /when the beta is released/);
    assert.doesNotMatch(BETA, /1\.0\.2/);
    assert.doesNotMatch(BETA, /bg-\[#faf9f6\]/);
  });

  it("lists the tester steps in order and keeps both Play links", () => {
    assert.match(BETA, /Sign in to Google Play with the same Google account you will use on the phone/);
    assert.match(BETA, /opt-in link/);
    assert.match(BETA, /ANDROID_PLAY_TESTING_URL/);
    assert.match(BETA, /ANDROID_PLAY_STORE_URL/);
    assert.match(BETA, /not a sideloaded APK/);
    assert.match(BETA, /once the beta is available/);
    assert.match(BETA, /works only after you opt in/);
    const signIn = BETA.indexOf("Sign in to Google Play");
    const optIn = BETA.indexOf("opt-in link");
    const install = BETA.indexOf("not a sideloaded APK");
    assert.ok(signIn < optIn && optIn < install, "steps must be sign in, then opt in, then install from Play");
  });
});

describe("the home-page app section offers the same public beta path", () => {
  it("uses the shared CTA and honest opening-soon copy", () => {
    assert.match(HOME, /AndroidBetaCta/);
    assert.match(HOME, /open testing opens/);
    assert.match(HOME, /join the test on Google Play, and the app appears in Play once the beta is released/);
    assert.match(HOME, /href="\/android-beta"/);
    assert.match(HOME, /How to join the beta/);
    assert.doesNotMatch(HOME, /1\.0\.2/);
  });
});

describe("Play CTAs are Android-only without breaking cached HTML", () => {
  it("renders both variants and toggles them with a client-side data attribute", () => {
    assert.match(CTA, /wg-android-only/);
    assert.match(CTA, /wg-non-android/);
    assert.match(CTA, /ANDROID_PLAY_TESTING_URL/);
    assert.match(CTA, /ANDROID_PLAY_STORE_URL/);
    assert.match(CTA, /works only after you opt in/);
    assert.match(CTA, /There is no iPhone App Store app/);
    assert.match(CTA, /Add to Home Screen/);
    assert.match(LAYOUT, /AndroidPlatformScript/);
    assert.match(ANDROID_APP, /ANDROID_PLATFORM_SCRIPT/);
    assert.match(ANDROID_APP, /data-wg-android/);
    assert.match(ANDROID_APP, /WhiteGloveItineraries\//);
    assert.match(CSS, /data-wg-android="1"/);
    assert.match(CSS, /html:not\(\[data-wg-android="1"\]\) \.wg-android-only/);
  });
});

describe("the /app surface hides a web Beta badge in the native shell", () => {
  it("renders the badge on /app and companion chrome, and CSS hides it for the native UA", () => {
    assert.match(APP, /WebBetaBadge/);
    assert.match(APP, /AndroidBetaCta compact inApp/);
    assert.match(APP, /Open testing is opening soon/);
    assert.match(readFileSync("components/companion/FamilyTripShell.tsx", "utf8"), /WebBetaBadge/);
    assert.match(readFileSync("components/companion/AppUtilityHeader.tsx", "utf8"), /WebBetaBadge/);
    assert.match(readFileSync("components/WebBetaBadge.tsx", "utf8"), />[\s]*Beta[\s]*</);
    assert.match(CSS, /data-wg-native-beta-shell="0"/);
    assert.match(CSS, /wg-web-beta-badge/);
  });
});

describe("footer and Digital Asset Links", () => {
  it("points the footer at /android-beta and registers the family app with both Play certificates", () => {
    assert.match(FOOTER, /href: "\/android-beta"/);
    assert.match(FOOTER, /Join the Android beta/);
    const links = JSON.parse(ASSETLINKS) as Array<{ target: { package_name: string; sha256_cert_fingerprints: string[] } }>;
    const family = links.find((entry) => entry.target.package_name === "com.whitegloveitineraries.family");
    const legacy = links.find((entry) => entry.target.package_name === "com.whitegloveitineraries.app");
    assert.ok(family, "the family package must be in Digital Asset Links");
    assert.ok(legacy, "the earlier .app package must be kept");
    assert.deepEqual(family.target.sha256_cert_fingerprints, [
      "1B:42:78:E9:FD:A6:AB:48:CA:D7:31:E8:D2:5B:BF:7B:D2:57:A8:56:55:EC:4C:52:3F:C9:F7:F1:B7:01:72:40",
      "3A:F9:8D:E9:A3:DA:39:F9:FF:3A:34:F1:DE:BF:00:B3:30:AD:2E:DC:19:E6:50:03:FF:70:12:C8:ED:8F:68:0A",
    ]);
  });
});

describe("shared Play URLs", () => {
  it("keeps the opt-in link and the store listing", () => {
    assert.match(ANDROID_APP, new RegExp(TESTING_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.match(ANDROID_APP, new RegExp(STORE_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  });
});
