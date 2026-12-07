import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ANDROID_ADVISOR_PACKAGE,
  ANDROID_APP_PACKAGE,
  ANDROID_APP_PACKAGES,
  ANDROID_FAMILY_PACKAGE,
  ANDROID_FAMILY_PLAY_SIGNING_SHA256,
  ANDROID_FAMILY_UPLOAD_SHA256,
  ANDROID_LEGACY_ITINERARIES_PACKAGE,
  ANDROID_PLAY_STORE_URL,
  ANDROID_PLAY_TESTING_URL,
  isAndroidAppHeaders,
  itinerariesPlayStoreIsLive,
  itinerariesPlayUrl,
  isAndroidUserAgent,
  isNativeFamilyBetaShell,
} from "@/lib/android-app";

/** Build a header accessor from a plain object, case-insensitive like Headers. */
function headers(map: Record<string, string>): (name: string) => string | null {
  const lower = new Map(Object.entries(map).map(([k, v]) => [k.toLowerCase(), v]));
  return (name) => lower.get(name.toLowerCase()) ?? null;
}

test("the canonical traveler package is the family app", () => {
  assert.equal(ANDROID_APP_PACKAGE, "com.whitegloveitineraries.family");
  assert.equal(ANDROID_FAMILY_PACKAGE, ANDROID_APP_PACKAGE);
  assert.ok((ANDROID_APP_PACKAGES as readonly string[]).includes(ANDROID_FAMILY_PACKAGE));
  assert.ok((ANDROID_APP_PACKAGES as readonly string[]).includes(ANDROID_LEGACY_ITINERARIES_PACKAGE));
});

test("the family Play App Signing and upload fingerprints match Digital Asset Links", () => {
  assert.equal(
    ANDROID_FAMILY_PLAY_SIGNING_SHA256,
    "1B:42:78:E9:FD:A6:AB:48:CA:D7:31:E8:D2:5B:BF:7B:D2:57:A8:56:55:EC:4C:52:3F:C9:F7:F1:B7:01:72:40",
  );
  assert.equal(
    ANDROID_FAMILY_UPLOAD_SHA256,
    "3A:F9:8D:E9:A3:DA:39:F9:FF:3A:34:F1:DE:BF:00:B3:30:AD:2E:DC:19:E6:50:03:FF:70:12:C8:ED:8F:68:0A",
  );
});

test("the app's X-Requested-With package is recognized", () => {
  assert.equal(isAndroidAppHeaders(headers({ "X-Requested-With": ANDROID_APP_PACKAGE })), true);
});

test("the earlier .app traveler package is still recognized", () => {
  assert.equal(isAndroidAppHeaders(headers({ "X-Requested-With": ANDROID_LEGACY_ITINERARIES_PACKAGE })), true);
  assert.equal(
    isAndroidAppHeaders(headers({ referer: `android-app://${ANDROID_LEGACY_ITINERARIES_PACKAGE}/` })),
    true,
  );
});

test("the Advisor app's package is recognized too, by header and by referrer", () => {
  const advisor = ANDROID_ADVISOR_PACKAGE;
  assert.ok((ANDROID_APP_PACKAGES as readonly string[]).includes(advisor));
  assert.equal(isAndroidAppHeaders(headers({ "X-Requested-With": advisor })), true);
  assert.equal(isAndroidAppHeaders(headers({ referer: `android-app://${advisor}/` })), true);
});

test("surrounding whitespace on the package name is tolerated", () => {
  assert.equal(isAndroidAppHeaders(headers({ "x-requested-with": `  ${ANDROID_APP_PACKAGE}  ` })), true);
});

test("the launch navigation's android-app referrer is recognized", () => {
  assert.equal(
    isAndroidAppHeaders(headers({ referer: `android-app://${ANDROID_APP_PACKAGE}/` })),
    true,
  );
});

test("an ordinary browser is not treated as the app", () => {
  assert.equal(isAndroidAppHeaders(headers({})), false);
  assert.equal(isAndroidAppHeaders(headers({ "x-requested-with": "XMLHttpRequest" })), false);
  assert.equal(
    isAndroidAppHeaders(headers({ referer: "https://whitegloveitineraries.com/" })),
    false,
  );
});

test("a different app's package is not treated as ours", () => {
  assert.equal(isAndroidAppHeaders(headers({ "x-requested-with": "com.example.other" })), false);
  assert.equal(
    isAndroidAppHeaders(headers({ referer: "android-app://com.example.other/" })),
    false,
  );
});

test("the public Play link is the open-testing join page unless the store listing is live", () => {
  assert.equal(
    ANDROID_PLAY_TESTING_URL,
    "https://play.google.com/apps/testing/com.whitegloveitineraries.family",
  );
  assert.equal(
    ANDROID_PLAY_STORE_URL,
    "https://play.google.com/store/apps/details?id=com.whitegloveitineraries.family",
  );
  assert.equal(itinerariesPlayStoreIsLive(), process.env.NEXT_PUBLIC_ITINERARIES_PLAY_STORE_AVAILABLE === "1");
  assert.equal(
    itinerariesPlayUrl(),
    itinerariesPlayStoreIsLive() ? ANDROID_PLAY_STORE_URL : ANDROID_PLAY_TESTING_URL,
  );
});

test("Android user agents are distinguished from iPhone and desktop browsers", () => {
  assert.equal(isAndroidUserAgent("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36"), true);
  assert.equal(isAndroidUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)"), false);
  assert.equal(isAndroidUserAgent("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)"), false);
  assert.equal(isAndroidUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"), false);
  assert.equal(isAndroidUserAgent(""), false);
  assert.equal(isAndroidUserAgent(null), false);
});

test("the native family beta shell is recognized from its user-agent token", () => {
  assert.equal(isNativeFamilyBetaShell("WhiteGloveItineraries/1.0.2 (beta; family)"), true);
  assert.equal(isNativeFamilyBetaShell("Mozilla/5.0 WhiteGloveItineraries/1.0.1 family"), true);
  assert.equal(isNativeFamilyBetaShell("Mozilla/5.0 WhiteGloveItineraries/1.0.1 beta"), true);
  assert.equal(isNativeFamilyBetaShell("Mozilla/5.0 WhiteGloveItineraries/1.0.1"), false);
  assert.equal(isNativeFamilyBetaShell("Mozilla/5.0 (Linux; Android 14) family beta"), false);
  assert.equal(isNativeFamilyBetaShell(""), false);
});
