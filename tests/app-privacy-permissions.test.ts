import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync("components/AppPrivacyNotice.tsx", "utf8");
const section = (from: string, to?: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `missing heading: ${from}`);
  const b = to ? src.indexOf(to, a + from.length) : src.indexOf("</section>", a);
  assert.ok(b > a, `missing end after: ${from}`);
  return src.slice(a, b);
};
const APP_203 = () => section("Android app 2.0.3</h4>", "Earlier Android versions and the travel app in your browser</h4>");
const OLDER = () => section("Earlier Android versions and the travel app in your browser</h4>");

describe("Travel app privacy: app permissions", () => {
  it("is dated for the 2.0.3 location update", () => {
    assert.match(src, /Updated December 20, 2026/);
  });

  it("is split by version instead of saying 1.0.2 and later", () => {
    assert.match(src, /App permissions/);
    assert.doesNotMatch(src, /version 1\.0\.2 and later/);
    assert.match(src, /What the app asks for depends on the version/);
    APP_203();
    OLDER();
  });

  it("2.0.3 location matches App Builder's paragraph and the in-app notice", () => {
    const s = APP_203();
    // App Builder's paragraph, word for word.
    assert.ok(s.includes("If you turn it on, the app reads your phone&rsquo;s precise or approximate location only while it is open, to show you on the trip map, give directions from where you are, and show which city you&rsquo;re in."));
    assert.ok(s.includes("Your location stays on your phone: it is never sent to White Glove Travel or anyone else, never stored on our servers, and never tracked, shared or sold."));
    assert.ok(s.includes("Directions and the hotel Map link open Google Maps with only the destination, never your position."));
    // Optional, the precise/approximate choice and the Settings → Privacy off-switch.
    assert.ok(s.includes("You can choose precise or approximate, and everything works either way."));
    assert.ok(s.includes("It&rsquo;s off unless you turn it on, and you can turn it off any time in Settings &rarr; Privacy."));
    // Weather uses the itinerary, not the position.
    assert.ok(s.includes("Weather uses your itinerary, not your location."));
  });

  it("2.0.3 map is credited to OpenStreetMap via OpenFreeMap, and nothing says Google provides it", () => {
    const s = APP_203();
    assert.ok(s.includes("OpenFreeMap tiles, which are based on OpenStreetMap data (&copy; OpenStreetMap contributors)"));
    assert.doesNotMatch(s, /map and (place|address) search are provided by Google/);
    assert.doesNotMatch(s, /geocod/i);
  });

  it("2.0.3 asks for the camera and microphone only on tap, and uses the Android photo picker", () => {
    const s = APP_203();
    assert.doesNotMatch(s, /does not use the microphone or the camera/);
    assert.doesNotMatch(s, /has no voice notes/);
    assert.ok(s.includes("The app asks for the camera only when you tap to take a photo, and for the microphone only when you tap to record a voice note."));
    assert.ok(s.includes("It records only while you&rsquo;re recording."));
    assert.ok(s.includes("the app uses the Android photo picker"));
    assert.ok(s.includes("never gets access to the rest of your photo library"));
    assert.ok(s.includes("Photos and voice notes you send are stored on our servers with the trip&rsquo;s messages, so the people in that conversation can see them and play them, under the same rules as other messages."));
  });

  it("2.0.3 location paragraph is unchanged by the camera and microphone update", () => {
    const s = APP_203();
    assert.ok(s.indexOf("<strong>Location (optional).</strong>") < s.indexOf("<strong>Camera and microphone.</strong>"));
  });

  it("earlier Android versions and the browser trip app keep voice notes and chat place-sharing on Google Maps", () => {
    const s = OLDER();
    assert.ok(s.includes("only when you tap to record a voice note in a trip conversation"));
    assert.ok(s.includes("The app may ask for your location when you choose to share a place in a trip conversation."));
    assert.ok(s.includes("The map and address search in that screen are provided by Google Maps"));
    assert.ok(s.includes("Earlier Android versions do not ask for the camera permission."));
  });
});
