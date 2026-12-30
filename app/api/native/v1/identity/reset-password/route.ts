import type { NextRequest } from "next/server";
import { disabledResponse, gate, guarded, identityError, identityJson, readBody } from "@/lib/native-identity-http";
import { requesterKey } from "@/lib/rate-limit";
import { resetPassword } from "@/lib/account-store";

export const dynamic = "force-dynamic";

/**
 * POST /api/native/v1/identity/reset-password
 * Verifies the 6-digit reset code and sets a new password.
 */
export async function POST(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const body = await readBody<{ email?: unknown; code?: unknown; password?: unknown }>(request);
    const email = typeof body?.email === "string" ? body.email.trim() : "";
    const code = typeof body?.code === "string" ? body.code.trim() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    if (!email || !code || !password) {
      return identityError(400, "bad-request", "Enter the email, code, and a new password.");
    }

    const limited = await gate([
      { key: `native-reset:${email.toLowerCase()}`, limit: 6, windowSeconds: 15 * 60 },
      { key: `native-reset-ip:${requesterKey(request.headers)}`, limit: 6, windowSeconds: 15 * 60 },
    ]);
    if (limited) return limited;

    const result = await resetPassword(email, code, password);
    if (!result.ok) {
      return identityError(400, "invalid-reset", result.error);
    }
    return identityJson({ ok: true, email: result.email });
  });
}
