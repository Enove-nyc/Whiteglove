import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { mergeTravelerProfile } from "../lib/traveler-profile-store";

describe("PR 592 fixes", () => {
  test("hideWallet removes the Wallet tab and personal wallet, and the door cache keys sharing", () => {
    const app = readFileSync("components/companion/CompanionApp.tsx", "utf8");
    assert.match(app, /if \(!hideWallet\) tabDefs\.push\(\["wallet"/);
    assert.match(app, /hideWallet \? homeScreen : walletScreen/);
    const door = readFileSync("app/t/[shareId]/app/page.tsx", "utf8");
    assert.match(door, /hideWallet=\{walletHidden\}/);
    assert.match(door, /hideCompanionWallet/);
    assert.match(door, /personalWalletKey=\{organizer \|\| walletHidden \? undefined/);
    const cache = readFileSync("lib/trip-app-cache.ts", "utf8");
    assert.match(cache, /sharingFingerprint/);
    assert.match(cache, /trip-shell-v2/);
  });

  test("traveler profile merge keeps a missing field and clears an explicit empty field", () => {
    const stored = { name: "[TEST] QA Profile", passportExpiry: "2031-04-02", loyalty: [{ id: "1", program: "El Al", number: "123" }], homeCity: "", homeAirport: "", seat: "", meal: "", travelers: [] };
    const kept = mergeTravelerProfile(stored, { name: "[TEST] QA Profile UI" });
    assert.equal(kept.name, "[TEST] QA Profile UI");
    assert.equal(kept.passportExpiry, "2031-04-02");
    assert.equal(kept.loyalty[0]?.number, "123");
    const cleared = mergeTravelerProfile(stored, { name: "", passportExpiry: "", loyalty: [] });
    assert.equal(cleared.name, "");
    assert.equal(cleared.passportExpiry, "");
    assert.equal(cleared.loyalty.length, 0);
    const card = readFileSync("components/TravelerProfileCard.tsx", "utf8");
    assert.match(card, /traveler-profile/);
    assert.match(card, /disabled=\{!ready\}/);
    const account = readFileSync("app/account/page.tsx", "utf8");
    assert.match(account, /readTravelerProfile/);
  });

  test("day map uses static pins instead of the loading placeholder", () => {
    const shell = readFileSync("components/companion/FamilyTripShell.tsx", "utf8");
    assert.match(shell, /DayMapPins/);
    assert.doesNotMatch(shell, /Loading map/);
  });

  test("bookmarklet host follows the serving origin", () => {
    const route = readFileSync("app/save-booking-bookmarklet.txt/route.ts", "utf8");
    assert.match(route, /new URL\(request\.url\)\.origin/);
    const ext = readFileSync("extension/save-booking/background.js", "utf8");
    assert.match(ext, /wgiOrigin/);
  });
});
