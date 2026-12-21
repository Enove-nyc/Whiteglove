import {
  accountCookieName,
  accountRecordGone,
  getCurrentAccountData,
  readSessionEmail,
  summarizeAccount,
} from "@/lib/account-core";
import { planOf } from "@/lib/account-plans";
import { cookieReader } from "@/lib/light-trip-api";

/**
 * Signed-in GET /api/account/me, answered by the Worker without starting Next
 * (free plan: 10 ms CPU). Exact same logic, JSON shape, headers and deleted-
 * account cookie clearing as app/api/account/me/route.ts.
 *
 * Signed-out visitors (no white_glove_account cookie) are already answered by
 * lib/light-api.ts before reaching here.
 */
export async function serveAccountMe(request: Request): Promise<Response> {
  const cookies = cookieReader(request.headers.get("cookie"));
  const cookie = cookies.get(accountCookieName())?.value;
  const sessionEmail = readSessionEmail(cookie);
  let account = sessionEmail ? await getCurrentAccountData(cookie) : null;
  const deleted = Boolean(sessionEmail) && !account && (await accountRecordGone(sessionEmail!));
  if (deleted) account = null;
  const summary = account ? summarizeAccount(account.email, account.record, account.data) : null;
  const plan = planOf(account?.record);
  const paid = plan !== "free";
  const headers = new Headers({
    "content-type": "application/json",
    "cache-control": "no-store, max-age=0",
  });
  if (deleted) {
    headers.append("set-cookie", accountCookieName() + "=; Path=/; Max-Age=0");
  }
  return new Response(
    JSON.stringify({
      signedIn: Boolean(sessionEmail) && !deleted,
      sessionEmail: deleted ? null : sessionEmail,
      account: summary,
      data: account?.data ?? null,
      plan,
      paid,
    }),
    { status: 200, headers },
  );
}
