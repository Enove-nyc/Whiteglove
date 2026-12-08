/**
 * May this request read this chat file? (GET /api/media, 2.0.3.)
 *
 * A chat photo or voice note stored since 2.0.3 carries the conversation it
 * was posted in (MediaScope, lib/media.ts). It is served only to someone who
 * can read that conversation right now, proven the same way the chat proves
 * it: for the trip-group chat, the account cookie, the app's Bearer token or
 * a personal-code door cookie, on the trip named by `share`; for the
 * companion chat, a live share link for that thread (plus the account cookie
 * where the link is a personal one).
 *
 *   "ok" · 401 nothing that identifies anyone · 403 identified, not a member.
 */
import { accountCookieName, getCurrentAccountData, resolveCompanionShare } from "@/lib/account-store";
import type { MediaScope } from "@/lib/media";
import { resolveTripGroupAccess } from "@/lib/trip-group-access";

type RequestLike = {
  headers: { get(name: string): string | null };
  cookies: { get(name: string): { value: string } | undefined };
};

export type MediaAccess = "ok" | 401 | 403;

const SHARE = /^[A-Za-z0-9_-]{12,128}$/;

export async function mayReadScopedMedia(request: RequestLike, scope: MediaScope, share: string | null): Promise<MediaAccess> {
  // Support photos are the support team's alone (the admin screen); never here.
  if (scope.kind === "support") return request.headers.get("authorization") || request.cookies.get(accountCookieName())?.value ? 403 : 401;
  if (!share || !SHARE.test(share)) {
    // No trip named: someone with no credentials at all is "sign in" (401);
    // anyone else simply isn't shown it.
    const credentialed = Boolean(request.headers.get("authorization") || request.cookies.get(accountCookieName())?.value);
    return credentialed ? 403 : 401;
  }
  try {
    if (scope.kind === "trip-group") {
      const access = await resolveTripGroupAccess(request, share, { names: false });
      if (!access.ok) return access.status === 401 ? 401 : 403;
      return access.member.group === scope.group ? "ok" : 403;
    }
    const account = request.headers.get("authorization") ? null : await getCurrentAccountData(request.cookies.get(accountCookieName())?.value);
    const resolved = await resolveCompanionShare(share, account?.email);
    if (!resolved || resolved.privateInvite) return 403;
    return resolved.chatKey === scope.chatKey ? "ok" : 403;
  } catch {
    return 403;
  }
}
