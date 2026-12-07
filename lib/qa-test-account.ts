import { identityKey } from "@/lib/identity";

/**
 * THE QA TEST ACCOUNT IS KNOWN FROM CONFIGURATION, NOT FROM A ROW.
 *
 * The permanent QA trip (App Tester BUG-015) lives on production so a phone can
 * open a real /i/{code}/app and /t/{id}/app. It is an ordinary account in every
 * way the site can see, which would otherwise make it count as a customer, show
 * up in "new accounts this week", and be swept by the daily jobs.
 *
 * `WGI_QA_TEST_ACCOUNTS` is a comma-separated list of the sign-in identities
 * (email addresses or E.164 numbers) that are QA fixtures. It is read here and
 * nowhere else. A list in the environment rather than a flag in the account
 * record because:
 *   - nothing a signed-in person can send can set it, so a customer cannot mark
 *     themselves out of a sweep, and
 *   - it needs no write to production data to turn on or off.
 *
 * Unset means nobody is a test account, which is exactly how the site behaved
 * before this existed.
 *
 * What a test account is excluded from, and nothing else:
 *   - the owner's customer counts (admin overview, Growth) — still LISTED on
 *     /admin/accounts, marked "QA test", so its plan can be managed;
 *   - the daily sweeps: flight-status, client reminders, family departure
 *     reminders and trip-alert emails;
 *   - any AeroDataBox lookup (checkTripFlightStatus), including the ones a page
 *     view would start.
 * Sign-in, sign-up, chat, wallet and the app itself behave exactly as for
 * anybody.
 */
export function qaTestAccounts(env: Record<string, string | undefined> = process.env): Set<string> {
  const raw = env.WGI_QA_TEST_ACCOUNTS ?? "";
  return new Set(
    raw
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => identityKey(item)),
  );
}

export function isQaTestAccount(identity: string | null | undefined, env: Record<string, string | undefined> = process.env): boolean {
  if (!identity) return false;
  const accounts = qaTestAccounts(env);
  return accounts.size > 0 && accounts.has(identityKey(identity));
}

/** The accounts that count as customers: everything but the QA fixtures. */
export function withoutQaTestAccounts<T extends { email: string }>(accounts: readonly T[], env: Record<string, string | undefined> = process.env): T[] {
  const test = qaTestAccounts(env);
  return test.size === 0 ? [...accounts] : accounts.filter((account) => !test.has(identityKey(account.email)));
}
