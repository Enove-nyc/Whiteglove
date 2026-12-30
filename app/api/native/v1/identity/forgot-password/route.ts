import type { NextRequest } from "next/server";
import { disabledResponse, gate, guarded, identityError, identityJson, readBody } from "@/lib/native-identity-http";
import { requesterKey } from "@/lib/rate-limit";
import { requestPasswordReset } from "@/lib/account-store";
import { resetCodeTo } from "@/lib/verification-delivery";
import { brandFromRequestHeaders } from "@/lib/site-brand-core";

export const dynamic = "force-dynamic";

const GENERIC_MESSAGE = "If that account exists, a reset code is on its way. It expires in 30 minutes.";

/**
 * POST /api/native/v1/identity/forgot-password
 * Requests a 6-digit password reset code via Resend email.
 * Always returns the same 200 response whether or not the account exists.
 */
export async function POST(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const body = await readBody<{ email?: unknown }>(request);
    const email = typeof body?.email === "string" ? body.email.trim() : "";
    if (!email) {
      return identityError(400, "bad-request", "Enter your email address or phone number.");
    }

    const limited = await gate([
      { key: `native-forgot:${email.toLowerCase()}`, limit: 3, windowSeconds: 15 * 60 },
      { key: `native-forgot-ip:${requesterKey(request.headers)}`, limit: 3, windowSeconds: 15 * 60 },
    ]);
    if (limited) return limited;

    const result = await requestPasswordReset(email);
    if (result.ok) {
      await resetCodeTo(result.email, result.resetCode, brandFromRequestHeaders(request.headers));
    }

    return identityJson({ ok: true, message: GENERIC_MESSAGE });
  });
}
