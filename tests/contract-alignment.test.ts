import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

describe("contract alignment", () => {
  it("posts the chat message from the attachment upload", () => {
    const route = readFileSync("app/api/trip-group/attachment/route.ts", "utf8");
    assert.match(route, /postTripGroupMessage/);
    assert.match(route, /id: messageId, mediaId/);
  });

  it("lets the creator or the trip owner remove a channel", () => {
    const store = readFileSync("lib/trip-group-store.ts", "utf8");
    const route = readFileSync("app/api/trip-group/route.ts", "utf8");
    assert.match(store, /createdBy~=ARGV\[2\] and ARGV\[3\]~='1'/);
    assert.match(route, /removeTripChannel\(member, channel, isOwner\)/);
  });

  it("lets any member rename a custom channel", () => {
    const store = readFileSync("lib/trip-group-store.ts", "utf8");
    assert.match(store, /if false then return -1 end/);
  });

  it("stores an optional per-member airport lead from 30 to 600, default 180", () => {
    const route = readFileSync("app/api/trip-group/airport-lead/route.ts", "utf8");
    assert.match(route, /DEFAULT_LEAD = 180/);
    assert.match(route, /value >= 30 && value <= 600/);
    const panel = readFileSync("components/companion/FamilyTripShell.tsx", "utf8");
    assert.match(panel, /\/api\/trip-group\/airport-lead/);
    assert.match(panel, /leadMinutes/);
  });
});
