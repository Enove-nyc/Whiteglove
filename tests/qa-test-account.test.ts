import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { isQaTestAccount, qaTestAccounts, withoutQaTestAccounts } from "@/lib/qa-test-account";

const listed = { WGI_QA_TEST_ACCOUNTS: " QA@Example.com , +1 (555) 010-0199 ,," };

describe("the QA test account list", () => {
  it("is off by default: unset or empty means nobody is a QA account", () => {
    assert.equal(qaTestAccounts({}).size, 0);
    assert.equal(qaTestAccounts({ WGI_QA_TEST_ACCOUNTS: "" }).size, 0);
    assert.equal(qaTestAccounts({ WGI_QA_TEST_ACCOUNTS: "  , ," }).size, 0);
    assert.equal(isQaTestAccount("qa@example.com", {}), false);
    assert.equal(isQaTestAccount("qa@example.com", { WGI_QA_TEST_ACCOUNTS: "" }), false);
    const all = [{ email: "qa@example.com" }, { email: "real@example.com" }];
    assert.deepEqual(withoutQaTestAccounts(all, {}).map((a) => a.email), all.map((a) => a.email));
  });

  it("matches only the listed QA accounts, ignoring case and phone spelling", () => {
    assert.equal(isQaTestAccount("qa@example.com", listed), true);
    assert.equal(isQaTestAccount("  QA@EXAMPLE.COM", listed), true);
    assert.equal(isQaTestAccount("+15550100199", listed), true);
    assert.equal(isQaTestAccount("someone@example.com", listed), false);
    assert.equal(isQaTestAccount("qa@example.com.au", listed), false);
    assert.equal(isQaTestAccount(null, listed), false);
  });

  it("leaves every other account in the customer counts", () => {
    const all = [{ email: "qa@example.com" }, { email: "real@example.com" }, { email: "+15550100199" }];
    assert.deepEqual(withoutQaTestAccounts(all, listed).map((a) => a.email), ["real@example.com"]);
  });
});

describe("where the QA test account is kept out", () => {
  const read = (path: string) => readFileSync(path, "utf8");

  it("the departure reminder skips a listed QA account before reading its trips", () => {
    const store = read("lib/account-store.ts");
    const fn = store.slice(store.indexOf("async function sendTravelerDepartureReminder"));
    assert.match(fn.slice(0, 400), /if \(isQaTestAccount\(owner\)\) return "skip";/);
  });

  it("client reminders and trip-alert emails skip listed QA accounts only", () => {
    assert.match(read("lib/cron-tasks.ts"), /withoutQaTestAccounts\(await listAllAccounts\(\)\)/);
    assert.match(read("app/api/cron/trip-alerts/route.ts"), /withoutQaTestAccounts\(await listAllAccounts\(\)\)/);
  });

  it("Growth customer counts leave QA accounts out, and the customer list still shows them", () => {
    assert.match(read("app/admin/settings/growth/page.tsx"), /withoutQaTestAccounts\(all\)/);
    assert.doesNotMatch(read("app/admin/accounts/page.tsx"), /withoutQaTestAccounts/);
    assert.match(read("components/AdminAccountsTable.tsx"), /a\.isTest \?/);
  });

  it("does not put the configured list into public or app responses", () => {
    for (const path of [
      "app/api/account/register/route.ts",
      "app/api/account/login/route.ts",
      "app/api/trip-group/route.ts",
      "app/api/account/wallet/route.ts",
      "app/api/connection/route.ts",
    ]) {
      assert.doesNotMatch(read(path), /qa-test-account|WGI_QA_TEST_ACCOUNTS/);
    }
  });
});
