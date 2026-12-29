import { identityKey } from "@/lib/identity";

/**
 * QA test accounts are named only by configuration.
 *
 * WGI_QA_TEST_ACCOUNTS is a comma-separated list of sign-in identities
 * (email or E.164). Unset or empty means nobody is a QA account, and every
 * caller behaves as it did before this existed.
 *
 * A listed account stays visible to the owner on /admin/accounts, marked
 * "QA test", but is left out of customer counts. Daily reminder and
 * trip-alert sweeps skip that account, so they skip the trips it owns.
 * Sign-in, sign-up, chat, wallet and the app do not read this list.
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

/** Accounts that count as customers: everything except the listed QA accounts. */
export function withoutQaTestAccounts<T extends { email: string }>(accounts: readonly T[], env: Record<string, string | undefined> = process.env): T[] {
  const test = qaTestAccounts(env);
  return test.size === 0 ? [...accounts] : accounts.filter((account) => !test.has(identityKey(account.email)));
}
