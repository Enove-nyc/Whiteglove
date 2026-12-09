import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ANDROID_APP_LIVE, ANDROID_PLAY_STORE_URL } from "@/lib/android-app";

test("B1 preserves every existing Android entry point until the separately approved B2 rollout", () => {
  assert.equal(ANDROID_APP_LIVE, false);
  assert.equal(ANDROID_PLAY_STORE_URL, "https://play.google.com/store/apps/details?id=com.whitegloveitineraries.family");
  assert.match(readFileSync("components/AndroidAppStatus.tsx", "utf8"), /href="\/android-beta"/);
  assert.match(readFileSync("components/ItinerariesHome.tsx", "utf8"), /<AndroidAppStatus \/>/);
  assert.match(readFileSync("components/Footer.tsx", "utf8"), /href: "\/android-beta"/);
  assert.match(readFileSync("lib/public-access.ts", "utf8"), /"\/android-beta"/);
  assert.ok(readFileSync("app/android-beta/page.tsx", "utf8").length > 0);
});
