import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import AndroidAppStatus from "@/components/AndroidAppStatus";
import { ANDROID_APP_LIVE, ANDROID_PLAY_STORE_URL } from "@/lib/android-app";

describe("the Android app status", () => {
  it("ships switched off, in one line of lib/android-app.ts", () => {
    assert.equal(ANDROID_APP_LIVE, false);
    assert.match(readFileSync("lib/android-app.ts", "utf8"), /^export const ANDROID_APP_LIVE = false;$/m);
  });

  it("says 'Android app coming soon' with no button and no link while it is off", () => {
    const html = renderToStaticMarkup(createElement(AndroidAppStatus, { live: false }));
    assert.match(html, /Android app coming soon/);
    assert.doesNotMatch(html, /<a |<button|href=|beta|tester/i);
  });

  it("shows a normal Download the app button to Google Play when it is on", () => {
    const html = renderToStaticMarkup(createElement(AndroidAppStatus, { live: true }));
    assert.match(html, /Download the app/);
    assert.match(html, /Get it on Google Play/);
    assert.match(html, /href="https:\/\/play\.google\.com\/store\/apps\/details\?id=com\.whitegloveitineraries\.family"/);
    assert.doesNotMatch(html, /coming soon|beta|tester|testing|early access/i);
    assert.equal(ANDROID_PLAY_STORE_URL, "https://play.google.com/store/apps/details?id=com.whitegloveitineraries.family");
  });

  it("follows the switch when no override is passed", () => {
    const html = renderToStaticMarkup(createElement(AndroidAppStatus));
    assert.equal(/Download the app/.test(html), ANDROID_APP_LIVE);
    assert.equal(/Android app coming soon/.test(html), !ANDROID_APP_LIVE);
  });

  it("leaves no beta page, beta link or opt-in wording on the public site", () => {
    for (const file of ["components/Footer.tsx", "components/ItinerariesHome.tsx", "lib/public-access.ts", "lib/site-map-entries.ts", "app/sitemap.ts", "public/llms.txt"]) {
      assert.doesNotMatch(readFileSync(file, "utf8"), /android-beta|Android beta|Get the beta|Join the beta|apps\/testing/i, file);
    }
  });
});
