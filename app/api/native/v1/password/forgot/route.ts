import type { NextRequest } from "next/server";
import { disabledResponse, guarded, identityJson, readBody } from "@/lib/native-identity-http";
import { rateLimit, requesterKey, tooManyMessage } from "@/lib/rate-limit";
import { requestPasswordReset } from "@/lib/account-store";
import { resetCodeTo } from "@/lib/verification-delivery";
import { brandFromRequestHeaders } from "@/lib/site-brand-core";

export const dynamic = "force-dynamic";

function contractError(status: number, code: string, error: string, retryAfter?: number) {
  const headers: Record<string, string> = {};
  if (retryAfter) headers["Retry-After"] = String(retryAfter);
  return identityJson(
    { error, code, ...(retryAfter ? { retryAfter } : {}) },
    status,
    headers,
  );
}

/**
 * POST /api/native/v1/password/forgot
 * Body: { email }
 * Returns 200 { ok: true } whether or not the account exists (no account-existence leak).
 */
export async function POST(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const body = await readBody<{ email?: unknown }>(request);
    const email = typeof body?.email === "string" ? body.email.trim() : "";
    if (!email) {
      return contractError(400, "bad-request", "Enter your email address or phone number.");
    }

    for (const key of [`native-forgot:${email.toLowerCase()}`, `native-forgot-ip:${requesterKey(request.headers)}`]) {
      const gate = await rateLimit(key, { limit: 3, windowSeconds: 15 * 60 });
      if (!gate.ok) {
        return contractError(429, "rate-limited", tooManyMessage(gate.retryAfter), gate.retryAfter);
      }
    }

    const result = await requestPasswordReset(email);
    if (result.ok) {
      await resetCodeTo(result.email, result.resetCode, brandFromRequestHeaders(request.headers));
    }

    return identityJson({ ok: true });
  });
}
