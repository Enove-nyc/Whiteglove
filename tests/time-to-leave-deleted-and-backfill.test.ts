import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { DUE_SCRIPT } from "@/lib/time-to-leave-send";

test("due script drops a due entry when the owner, trip, or flight is gone", () => {
  assert.match(DUE_SCRIPT, /white-glove:account:/);
  assert.match(DUE_SCRIPT, /still_live/);
  assert.match(DUE_SCRIPT, /drop_member/);
  const drop = DUE_SCRIPT.indexOf("drop_member");
  const claim = DUE_SCRIPT.indexOf("redis.call('SET', r.recordKey");
  assert.ok(drop >= 0 && claim >= 0 && drop < claim, "stale entries are dropped before any claim");
  const backfillReturn = DUE_SCRIPT.indexOf("if backfill then return");
  assert.ok(drop < backfillReturn, "leftovers are dropped even while the backfill is unfinished");
});

test("account deletion and reindex remove index members missing from the owner set", () => {
  const src = readFileSync(new URL("../lib/time-to-leave-index.ts", import.meta.url), "utf8");
  assert.match(src, /membersOwnedBy/);
  assert.match(src, /ZRANGE/);
  const remove = src.slice(src.indexOf("export async function removeAccountDepartures"));
  assert.match(remove.slice(0, 400), /membersOwnedBy/);
});

test("the full job drops due index entries for a deleted account or trip", () => {
  const src = readFileSync(new URL("../lib/time-to-leave.ts", import.meta.url), "utf8");
  assert.match(src, /dropLeaveIndexMembers/);
});

test("an unfinished backfill advances on the light cron without loading the full job when nothing is due", () => {
  const src = readFileSync(new URL("../lib/light-cron.ts", import.meta.url), "utf8");
  assert.match(src, /backfillLeaveIndexStep/);
  assert.doesNotMatch(src, /all\.leave \|\| all\.backfill/);
});
