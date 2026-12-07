import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { isQaTestAccount, qaTestAccounts, withoutQaTestAccounts } from "@/lib/qa-test-account";

const env = { WGI_QA_TEST_ACCOUNTS: " QA@Example.com , +1 (555) 010-0199 ,," };

describe("the QA test account list", () => {
  it("is empty, and nobody is a test account, when the variable is unset", () => {
    assert.equal(qaTestAccounts({}).size, 0);
    assert.equal(isQaTestAccount("qa@example.com", {}), false);
    assert.equal(isQaTestAccount("", env), false);
    assert.equal(isQaTestAccount(null, env), false);
  });

  it("matches the way an account is keyed: case, spacing and phone spelling do not matter", () => {
    assert.equal(isQaTestAccount("qa@example.com", env), true);
    assert.equal(isQaTestAccount("  QA@EXAMPLE.COM", env), true);
    assert.equal(isQaTestAccount("+15550100199", env), true);
    assert.equal(isQaTestAccount("someone@example.com", env), false);
    assert.equal(isQaTestAccount("qa@example.com.au", env), false);
  });

  it("takes test accounts out of customer counts and leaves everyone else", () => {
    const all = [{ email: "qa@example.com" }, { email: "real@example.com" }, { email: "+15550100199" }];
    assert.deepEqual(withoutQaTestAccounts(all, env).map((a) => a.email), ["real@example.com"]);
    assert.deepEqual(withoutQaTestAccounts(all, {}).map((a) => a.email), all.map((a) => a.email));
  });
});

describe("where the QA test account is kept out", () => {
  const read = (path: string) => readFileSync(path, "utf8");

  it("the flight-status check returns before any lookup, so no page view can start one", () => {
    const store = read("lib/account-store.ts");
    const fn = store.slice(store.indexOf("export async function checkTripFlightStatus"));
    assert.match(fn.slice(0, 400), /if \(isQaTestAccount\(email\)\) return \[\];/);
  });

  it("the family departure reminder skips it", () => {
    const store = read("lib/account-store.ts");
    const fn = store.slice(store.indexOf("async function sendTravelerDepartureReminder"));
    assert.match(fn.slice(0, 300), /if \(isQaTestAccount\(owner\)\) return "skip";/);
  });

  it("the daily sweeps and the trip-alerts email never iterate it", () => {
    const tasks = read("lib/cron-tasks.ts");
    assert.equal((tasks.match(/withoutQaTestAccounts\(await listAllAccounts\(\)\)/g) ?? []).length, 2);
    assert.match(read("app/api/cron/trip-alerts/route.ts"), /withoutQaTestAccounts\(await listAllAccounts\(\)\)/);
  });

  it("the owner's customer counts do not include it, though the customer list still shows it", () => {
    assert.match(read("app/admin/page.tsx"), /listAllAccounts\(\)\.then\(\(all\) => withoutQaTestAccounts\(all\)\)/);
    assert.match(read("app/admin/settings/growth/page.tsx"), /listAllAccounts\(\)\.then\(\(all\) => withoutQaTestAccounts\(all\)\)/);
    assert.doesNotMatch(read("app/admin/accounts/page.tsx"), /withoutQaTestAccounts/);
  });

  it("the customer list marks it so nobody mistakes it for a customer", () => {
    assert.match(read("components/AdminAccountsTable.tsx"), /a\.isTest && .*QA test/);
  });

  it("sign-up, sign-in, chat and wallet do not read the list at all", () => {
    for (const path of ["app/api/account/register/route.ts", "app/api/account/login/route.ts", "app/api/trip-group/route.ts", "app/api/account/wallet/route.ts"]) {
      assert.doesNotMatch(read(path), /qa-test-account/);
    }
  });
});
