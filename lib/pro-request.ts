/**
 * Request authentication helper for Pro-only routes.
 *
 * Accepts either:
 *  - Authorization: Bearer <native access token> (verified via verifyAccessToken)
 *  - Web session cookie (readSessionEmail)
 *
 * Non-Pro and unauthenticated callers receive 404 so Pro endpoints remain
 * completely invisible to everyone else.
 */

import { NextRequest, NextResponse } from "next/server";
import { accountCookieName, readSessionEmail } from "@/lib/account-store";
import { bearerOf, verifyAccessToken } from "@/lib/traveler-identity";
import { isProEmail } from "@/lib/pro";

export async function resolveRequestEmail(request: NextRequest): Promise<string | null> {
  const bearer = bearerOf(request);
  if (bearer) {
    const verified = await verifyAccessToken(bearer);
    if (verified.ok && verified.value.accountEmail) {
      return verified.value.accountEmail.trim().toLowerCase();
    }
    return null;
  }
  const cookieEmail = readSessionEmail(request.cookies.get(accountCookieName())?.value);
  return cookieEmail ? cookieEmail.trim().toLowerCase() : null;
}

export async function requirePro(
  request: NextRequest,
): Promise<{ ok: true; email: string } | { ok: false; response: NextResponse }> {
  const email = await resolveRequestEmail(request);
  if (!email || !isProEmail(email)) {
    return { ok: false, response: NextResponse.json({ error: "Not found." }, { status: 404 }) };
  }
  return { ok: true, email };
}
