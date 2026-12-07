import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

describe("Travel app privacy: app permissions", () => {
  const src = readFileSync("components/AppPrivacyNotice.tsx", "utf8");
  it("is dated for the 1.0.2 permissions update", () => {
    assert.match(src, /Updated December 7, 2026/);
  });
  it("explains microphone, location and camera use", () => {
    assert.match(src, /App permissions/);
    assert.match(src, /only when you tap to record a voice note/);
    assert.match(src, /does not track your location in the background/);
    assert.match(src, /The app does not use your camera/);
  });
});
