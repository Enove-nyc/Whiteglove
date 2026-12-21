import assert from "node:assert/strict";
import test from "node:test";
import { DUE_SCRIPT, sendClaimedLeaveEmails } from "@/lib/time-to-leave-send";

test("due script does not claim while the index backfill is unfinished", () => {
  const backfill = DUE_SCRIPT.indexOf("backfill-done");
  const claim = DUE_SCRIPT.indexOf("redis.call('SET', r.recordKey");
  assert.ok(backfill >= 0, "script checks the backfill-done marker");
  assert.ok(claim >= 0, "script claims a recipient record");
  assert.ok(backfill < claim, "backfill check runs before any claim");
  assert.match(DUE_SCRIPT, /local backfill = not redis\.call\('GET', 'white-glove:time-to-leave:backfill-done'\)/);
  assert.match(DUE_SCRIPT, /if backfill then return '\{"backfill":true\}' end/);
});

test("due script checks every prepared copy before it claims a recipient", () => {
  const firstMissing = DUE_SCRIPT.indexOf('return \'{"missing":true}\'');
  const claim = DUE_SCRIPT.indexOf("redis.call('SET', r.recordKey");
  const loops = [...DUE_SCRIPT.matchAll(/for _, m in ipairs\(members\) do/g)].map((m) => m.index ?? -1);
  assert.ok(loops.length >= 2, "prepared copies are checked in a pass before the claim pass");
  assert.ok(firstMissing >= 0 && firstMissing < claim, "a missing prepared copy returns before any claim");
  assert.ok(loops.every((i) => i < claim), "both passes start before claims");
  assert.ok(loops[loops.length - 1] > firstMissing, "the claim pass starts after the prepared-copy check");
});

test("a backfill result is not treated as a prepared send", async () => {
  const result = await sendClaimedLeaveEmails({ backfill: true, due: 1, skipped: 0 });
  assert.equal(result, null);
});
