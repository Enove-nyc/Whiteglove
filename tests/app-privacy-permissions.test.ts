import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

describe("Travel app privacy: app permissions", () => {
  const src = readFileSync("components/AppPrivacyNotice.tsx", "utf8");
  it("is dated for the 2.0.3 location update", () => {
    assert.match(src, /Updated December 8, 2026/);
  });
  it("explains microphone, location and camera use", () => {
    assert.match(src, /App permissions/);
    assert.match(src, /only when you tap to record a voice note/);
    assert.match(src, /does not track your location in the background/);
    assert.match(src, /The app does not use your camera/);
  });

  it("covers the optional 2.0.3 location for the trip map, directions and Today city", () => {
    assert.match(src, /Location on the trip map \(Android app 2\.0\.3\)\./);
    assert.match(src, /show where you are on the trip map, to give directions from where you are, and to show which city you&rsquo;re in on the Today screen/);
    assert.match(src, /This is optional and off unless you turn it on\. You can choose precise or approximate location/);
    assert.match(src, /turn it off at any time in Settings &rarr; Privacy in the app or in your Android settings/);
    assert.match(src, /It is not sent to us or to the weather service, and it is not tracked, shared or sold/);
    // 2.0.3 does not reverse-geocode the phone's position (Play data-safety doc, App Builder 8:45 AM ET).
    assert.match(src, /The city on Today is found on your phone by matching your position with the places on your trip/);
    assert.doesNotMatch(src, /geocod/i);
  });
  it("does not say the chat place-sharing is the only location use", () => {
    assert.doesNotMatch(src, /asks for your location only when you choose to share a place/);
  });
});
