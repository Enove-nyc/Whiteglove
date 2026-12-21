import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { accountCookieName, accountRecordGone, getCurrentAccountData, readSessionEmail, summarizeAccount } from "@/lib/account-core";
import { planOf } from "@/lib/account-plans";

export const dynamic = "force-dynamic";

export async function GET() {
  const cookieStore = await cookies();
  const cookie = cookieStore.get(accountCookieName())?.value;
  // A valid signed session is the source of truth for "signed in", separate
  // from whether the saved record can be read this moment.
  const sessionEmail = readSessionEmail(cookie);
  // One read of the record and its data (free plan, 10 ms of CPU): this used
  // to read both twice, once for the summary and once for the data.
  let account = sessionEmail ? await getCurrentAccountData(cookie) : null;
  // A cookie whose account was deleted (the record is gone) is a dead session:
  // the visitor is signed out, and the cookie is cleared (PR #574 N2).
  const deleted = Boolean(sessionEmail) && !account && (await accountRecordGone(sessionEmail!));
  if (deleted) account = null;
  const summary = account ? summarizeAccount(account.email, account.record, account.data) : null;
  // The advisor-tool links in AccountMenu need this to know which ones to
  // show — read off the record already fetched above rather than a second
  // round-trip through the plan store.
  const plan = planOf(account?.record);
  // On any paid plan, however they came by it. The header reads this to turn
  // the hand in the logo gold for the member — a quiet mark of a paid
  // account, seen only in their own view.
  const paid = plan !== "free";
  const response = NextResponse.json(
    {
      signedIn: Boolean(sessionEmail) && !deleted,
      sessionEmail: deleted ? null : sessionEmail,
      account: summary,
      data: account?.data ?? null,
      plan,
      paid,
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
  if (deleted) response.cookies.set(accountCookieName(), "", { maxAge: 0, path: "/" });
  return response;
}
