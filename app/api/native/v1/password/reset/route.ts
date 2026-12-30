import type { NextRequest } from "next/server";
import { disabledResponse, guarded, identityJson, readBody } from "@/lib/native-identity-http";
import { rateLimit, requesterKey, tooManyMessage } from "@/lib/rate-limit";
import { resetPassword } from "@/lib/account-store";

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

function classifyResetError(message: string): { status: number; code: string; error: string } {
  const lower = message.toLowerCase();
  if (lower.includes("expired")) {
    return { status: 400, code: "expired", error: message };
  }
  if (lower.includes("password") && !lower.includes("could not be updated")) {
    return { status: 400, code: "weak-password", error: message };
  }
  if (lower.includes("could not be updated")) {
    return { status: 503, code: "unavailable", error: message };
  }
  // Normalize unknown-account / no-active-code / wrong-code into invalid-code (no account enumeration).
  return { status: 400, code: "invalid-code", error: "That reset code is not valid." };
}

/**
 * POST /api/native/v1/password/reset
 * Body: { email, code, password }
 * Verifies the emailed 6-digit code and sets a new password.
 * Returns 200 { ok: true } (does not return tokens, matching the web reset flow).
 */
export async function POST(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const body = await readBody<{ email?: unknown; code?: unknown; password?: unknown }>(request);
    const email = typeof body?.email === "string" ? body.email.trim() : "";
    const code = typeof body?.code === "string" ? body.code.trim() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    if (!email || !code || !password) {
      return contractError(400, "bad-request", "Enter the email, code, and a new password.");
    }

    for (const key of [`native-reset:${email.toLowerCase()}`, `native-reset-ip:${requesterKey(request.headers)}`]) {
      const gate = await rateLimit(key, { limit: 6, windowSeconds: 15 * 60 });
      if (!gate.ok) {
        return contractError(429, "rate-limited", tooManyMessage(gate.retryAfter), gate.retryAfter);
      }
    }

    const result = await resetPassword(email, code, password);
    if (!result.ok) {
      const mapped = classifyResetError(result.error);
      return contractError(mapped.status, mapped.code, mapped.error);
    }

    return identityJson({ ok: true });
  });
}
