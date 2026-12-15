import assert from "node:assert/strict";
import { test } from "node:test";
import { familyChatMember, groupKey } from "../lib/trip-group-identity";
import { readFileSync } from "node:fs";

test("family chat keeps the existing stable member ID across devices and reissued invitations", () => {
  const owner = "owner@example.test", account = "alice@example.test", trip = "trip-one";
  const first = familyChatMember(owner, trip, account, "Alice");
  const second = familyChatMember(owner, trip, account, "Alice updated");
  assert.equal(first.group, groupKey(JSON.stringify([owner,trip])));
  assert.equal(first.id, groupKey(JSON.stringify([first.group,account])));
  assert.equal(first.id, second.id);
  assert.equal(first.group, second.group);
  const organizer = familyChatMember(owner, trip, owner, "Owner");
  assert.equal(first.group, organizer.group);
  assert.notEqual(first.id, organizer.id);
  assert.notEqual(first.id, familyChatMember(owner,trip,"bob@example.test","Alice").id);
  assert.notEqual(first.group, familyChatMember(owner,"trip-two",account,"Alice").group);
});

test("family chat endpoint uses account identity rather than browser membership cookies", () => {
  // Who-is-asking lives in lib/trip-group-access.ts (shared with /api/media since 2.0.3).
  const route = readFileSync("app/api/trip-group/route.ts","utf8") + readFileSync("lib/trip-group-access.ts","utf8");
  assert.match(route,/resolveTripGroupAccess/);
  assert.match(route,/getCurrentAccountSummary/);
  assert.match(route,/getSharedTraveler\(code, account.email\)/);
  assert.match(route,/getOwnedTripChatAccess\(code, account.email\)/);
  assert.match(route,/familyChatMember\(/);
  assert.doesNotMatch(route,/signMember|readMember|memberCookieName|randomUUID|currentBrand/);
});

test("the family chat group matches tripGroup(), whatever the owner's email casing", async () => {
  const { tripGroup } = await import("../lib/traveler-identity");
  const account = "alice@example.test";
  for (const owner of ["owner@example.test", "Owner@Example.Test", "  owner@example.test "]) {
    assert.equal(familyChatMember(owner, "trip-one", account, "Alice").group, await tripGroup("owner@example.test", "trip-one"), owner);
  }
  assert.equal(familyChatMember("owner@example.test", "trip-one", account, "Alice").group, groupKey(JSON.stringify(["owner@example.test", "trip-one"])));
});
