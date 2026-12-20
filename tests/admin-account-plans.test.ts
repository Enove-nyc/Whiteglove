import assert from "node:assert/strict";
import { test } from "node:test";
import { ADMIN_ACCOUNT_PLANS, ADMIN_ACCOUNT_LABELS, isAdminAccountPlan } from "../lib/admin-account-plans";

test("only Regular and Pro are selectable without rewriting legacy plan keys", () => {
  assert.deepEqual(ADMIN_ACCOUNT_PLANS, ["free", "pro"]);
  assert.equal(ADMIN_ACCOUNT_LABELS.free, "Regular");
  assert.equal(ADMIN_ACCOUNT_LABELS.pro, "Pro");
  for (const plan of ["one_trip", "starter", "admin", null]) assert.equal(isAdminAccountPlan(plan), false);
  assert.match(ADMIN_ACCOUNT_LABELS.starter, /Legacy/);
});
