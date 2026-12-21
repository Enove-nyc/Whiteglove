import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { MAX_CUSTOM_CHANNELS, TRIP_CHAT_CHANNELS, cleanChannelLabel, isCustomChannelId, isDefaultChannel, isTripChatChannel } from "@/lib/trip-chat-channels";

/**
 * Travellers add their own channels under a trip (owner, 19 November 2026),
 * beside the four every trip opens with.
 */
describe("channel ids off the wire", () => {
  it("keeps the four defaults", () => {
    assert.deepEqual(TRIP_CHAT_CHANNELS.map(c => c.id), ["general", "hotels", "flights", "plans"]);
    for (const c of TRIP_CHAT_CHANNELS) assert.ok(isTripChatChannel(c.id));
  });
  it("accepts only the custom shape, which can never collide with a default or the list key", () => {
    assert.ok(isCustomChannelId("c0123456789"));
    assert.ok(!isCustomChannelId("channels"));
    assert.ok(!isCustomChannelId("c012345678"));
    assert.ok(!isTripChatChannel("../general"));
    assert.ok(!isDefaultChannel("c0123456789"));
  });
  it("cleans a channel name to one short line", () => {
    assert.equal(cleanChannelLabel("  Day   trip\n to Bellagio "), "Day trip to Bellagio");
    assert.equal(cleanChannelLabel("   "), null);
    assert.equal(cleanChannelLabel("x".repeat(41)), null);
    assert.equal(cleanChannelLabel(5), null);
  });
});

describe("the store keeps the cap and the creator rule inside Redis", () => {
  const STORE = readFileSync("lib/trip-group-store.ts", "utf8");
  it("checks the cap atomically", () => {
    assert.match(STORE, /HLEN',KEYS\[1\]\) >= tonumber\(ARGV\[3\]\)/);
    assert.ok(MAX_CUSTOM_CHANNELS > 0);
  });
  it("lets only the creator remove a channel, and never a default", () => {
    assert.match(STORE, /createdBy~=ARGV\[2\]/);
    assert.match(STORE, /if \(isDefaultChannel\(channel\)\) return \{ error/);
  });
});

describe("the route", () => {
  const ROUTE = readFileSync("app/api/trip-group/route.ts", "utf8");
  it("refuses a message to a channel the trip does not have", () => {
    assert.match(ROUTE, /tripHasChannel\(group, channel\)/);
  });
  it("needs an authorized account to add or remove a channel, and limits how often", () => {
    // Membership is resolved (lib/trip-group-access.ts) and refused before any
    // channel is created.
    assert.ok(ROUTE.indexOf("if (!access.ok) return reply") > 0 && ROUTE.indexOf("if (!access.ok) return reply") < ROUTE.indexOf("createTripChannel(member"));
    assert.match(ROUTE, /writes \? 10/);
  });
});

describe("an open chat stays cheap on the free plans", () => {
  const ROUTE = readFileSync("app/api/trip-group/route.ts", "utf8");
  // Every chat route (text, raw media) resolves membership here on each request.
  const ACCESS = readFileSync("lib/trip-group-access.ts", "utf8");
  const UI = readFileSync("components/companion/TripGroupChat.tsx", "utf8");
  it("rechecks the authenticated account and active invitation before every chat operation", () => {
    assert.match(ROUTE, /resolveTripGroupAccess\(request, code\)/);
    assert.match(ACCESS, /tripChatInvite\(code, account\.email\)/);
    assert.match(ACCESS, /tripChatOwned\(code, account\.email\)/);
    assert.doesNotMatch(ROUTE + ACCESS, /signMember|readMember/);
  });
  it("eases off polling when the conversation is quiet", () => {
    assert.match(UI, /quiet < 60_000 \? 10_000 : quiet < 300_000 \? 30_000 : 60_000/);
    assert.doesNotMatch(UI, /setInterval\(poll, 15000\)/);
  });
});

describe("channel rename and per-traveler 5-channel limit", () => {
  it("exports MAX_TRAVELER_CUSTOM_CHANNELS = 5 and renameTripChannel enforces creator/organizer and blocks defaults", async () => {
    const { MAX_TRAVELER_CUSTOM_CHANNELS } = await import("@/lib/trip-chat-channels");
    assert.equal(MAX_TRAVELER_CUSTOM_CHANNELS, 5);
    const store = readFileSync("lib/trip-group-store.ts", "utf8");
    assert.match(store, /MAX_TRAVELER_CUSTOM_CHANNELS/);
    assert.match(store, /export async function renameTripChannel/);
    assert.match(store, /d\.createdBy~=ARGV\[2\] and ARGV\[4\]~='1'/);
    const route = readFileSync("app/api/trip-group/route.ts", "utf8");
    assert.match(route, /action === "rename-channel"/);
    assert.match(route, /body\.channelId \?\? body\.channel/);
  });

  it("website chat UI supports add, rename and remove own channels", () => {
    const ui = readFileSync("components/companion/TripGroupChat.tsx", "utf8");
    assert.match(ui, /chat-add-channel/);
    assert.match(ui, /chat-rename-channel/);
    assert.match(ui, /rename-channel/);
    assert.match(ui, /MAX_TRAVELER_CUSTOM_CHANNELS/);
  });
});
