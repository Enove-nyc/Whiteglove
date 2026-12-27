import type { NextRequest } from "next/server";
import { identityKey } from "@/lib/identity";
import { disabledResponse, fromOutcome, gate, guarded, identityError, identityJson, readBody } from "@/lib/native-identity-http";
import { requesterKey } from "@/lib/rate-limit";
import { recordSignIn, whereFrom } from "@/lib/signin-log";
import { loginForNative } from "@/lib/traveler-identity";
import type { NativeLoginRequest, NativeTokenResponse } from "@/types/native-identity";

/**
 * POST /api/native/v1/identity/login {email, password, shareId?}
 * The website's own password check (verifyAccountStatus), one step, no
 * cookie. → 200 NativeTokenResponse; 401 invalid-credentials (generic, also
 * for an unverified or Google-only account); 409 choose-trip {trips[]} when no
 * shareId and the account is on several trips; 403 not-on-trip.
 */
export async function POST(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const body = await readBody<NativeLoginRequest>(request);
    if (!body || typeof body.email !== "string" || typeof body.password !== "string" || !body.email.trim() || !body.password || body.email.length > 254 || body.password.length > 256
      || (body.shareId !== undefined && (typeof body.shareId !== "string" || !/^[A-Za-z0-9_-]{6,128}$/.test(body.shareId)))) {
      return identityError(400, "bad-request", "Send email and password.");
    }
    // Same email bucket as the website's login, so the two doors share one budget.
    const limited = await gate([
      { key: `login:${body.email.toLowerCase()}`, limit: 10, windowSeconds: 15 * 60 },
      { key: `ti-login-ip:${requesterKey(request.headers)}`, limit: 10, windowSeconds: 15 * 60 },
    ]);
    if (limited) return limited;
    const outcome = await loginForNative(body.email, body.password, body.shareId ?? null, (body as { code?: unknown }).code);
    if (!outcome.ok && (outcome.error === "two-factor-required" || outcome.error === "two-factor-invalid")) {
      return identityJson({ error: outcome.error, code: outcome.error, message: outcome.message, twoFactorRequired: true }, 401);
    }
    if (outcome.ok) await recordSignIn({ at: new Date().toISOString(), how: "account", email: identityKey(body.email), ...whereFrom(request.headers) }).catch(() => undefined);
    return fromOutcome(outcome, (value: NativeTokenResponse) => identityJson(value));
  });
}
