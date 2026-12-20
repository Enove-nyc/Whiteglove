import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import AndroidAppStatus from "@/components/AndroidAppStatus";
import { ANDROID_APP_LIVE, ANDROID_PLAY_STORE_URL } from "@/lib/android-app";

describe("the Android app status", () => {
  it("ships switched on (the app is on Google Play), in one line of lib/android-app.ts", () => {
    assert.equal(ANDROID_APP_LIVE, true);
    assert.match(readFileSync("lib/android-app.ts", "utf8"), /^export const ANDROID_APP_LIVE = true;$/m);
  });

  it("shows nothing, and never 'coming soon', while it is off", () => {
    const html = renderToStaticMarkup(createElement(AndroidAppStatus, { live: false }));
    assert.equal(html, "");
  });

  it("shows a normal Get it on Google Play button to Google Play when it is on", () => {
    const html = renderToStaticMarkup(createElement(AndroidAppStatus, { live: true }));
    assert.match(html, /Get it on Google Play/);
    assert.match(html, /href="https:\/\/play\.google\.com\/store\/apps\/details\?id=com\.whitegloveitineraries\.family"/);
    assert.doesNotMatch(html, /coming soon|beta|tester|testing|early access/i);
    assert.equal(ANDROID_PLAY_STORE_URL, "https://play.google.com/store/apps/details?id=com.whitegloveitineraries.family");
  });

  it("follows the switch when no override is passed", () => {
    const html = renderToStaticMarkup(createElement(AndroidAppStatus));
    assert.equal(/Get it on Google Play/.test(html), ANDROID_APP_LIVE);
    assert.equal(/Android app coming soon/.test(html), !ANDROID_APP_LIVE);
  });

  it("leaves no beta page, beta link or opt-in wording on the public site", () => {
    for (const file of ["components/Footer.tsx", "components/ItinerariesHome.tsx", "lib/public-access.ts", "lib/site-map-entries.ts", "app/sitemap.ts", "public/llms.txt"]) {
      assert.doesNotMatch(readFileSync(file, "utf8"), /android-beta|Android beta|Get the beta|Join the beta|apps\/testing/i, file);
    }
  });
});
