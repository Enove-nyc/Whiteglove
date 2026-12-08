/** Helpers for the web identity routes (/api/trip-identity/*). */
import type { NextRequest, NextResponse } from "next/server";
import { accountCookieName, getCurrentAccountSummary, getTripForIdentity } from "@/lib/account-store";
import { identityError } from "@/lib/native-identity-http";
import { identityKey } from "@/lib/identity";
import { sameOrigin } from "@/lib/secure-access";

/** The signed-in organizer of `tripId`, or an error response. Owner only: identity tools change who is on the trip. */
export async function organizerOf(request: NextRequest, tripId: unknown): Promise<{ ok: true; ownerEmail: string; tripId: string } | { ok: false; response: NextResponse }> {
  if (!sameOrigin(request)) return { ok: false, response: identityError(403, "forbidden", "Please open the trip again.") };
  if (typeof tripId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(tripId)) return { ok: false, response: identityError(400, "bad-request", "Which trip?") };
  const account = await getCurrentAccountSummary(request.cookies.get(accountCookieName())?.value);
  if (!account) return { ok: false, response: identityError(401, "unauthorized", "Sign in as the trip's organizer.") };
  const owner = identityKey(account.email);
  if (!(await getTripForIdentity(owner, tripId))) return { ok: false, response: identityError(404, "code-not-recognized", "That trip was not found on your account.") };
  return { ok: true, ownerEmail: owner, tripId };
}
export const SHARE_SHAPE = /^[A-Za-z0-9_-]{6,128}$/;
