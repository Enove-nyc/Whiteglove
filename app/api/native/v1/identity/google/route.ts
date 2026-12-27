import type { NextRequest } from "next/server";
import { identityKey } from "@/lib/identity";
import { disabledResponse, fromOutcome, gate, guarded, identityError, identityJson, readBody } from "@/lib/native-identity-http";
import { requesterKey } from "@/lib/rate-limit";
import { recordSignIn, whereFrom } from "@/lib/signin-log";
import { loginForNativeAccount } from "@/lib/traveler-identity";
import type { NativeTokenResponse } from "@/types/native-identity";

export const dynamic = "force-dynamic";

const ISSUERS = new Set(["accounts.google.com", "https://accounts.google.com"]);

function audiences(): string[] {
  const ids = [process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_ANDROID_CLIENT_ID]
    .flatMap((value) => (value ?? "").split(","))
    .map((value) => value.trim())
    .filter(Boolean);
  return [...new Set(ids)];
}

type TokenInfo = {
  iss?: string;
  aud?: string;
  azp?: string;
  exp?: string;
  email?: string;
  email_verified?: string | boolean;
  name?: string;
  sub?: string;
  error_description?: string;
};

/**
 * POST /api/native/v1/identity/google { idToken, shareId?, code? }
 * Verifies a Google ID token, links or opens the matching account, then returns
 * the same NativeTokenResponse as POST /api/native/v1/identity/login.
 */
export async function POST(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const body = await readBody<{ idToken?: unknown; shareId?: unknown; code?: unknown }>(request, 8192);
    if (!body || typeof body.idToken !== "string" || body.idToken.length < 20 || body.idToken.length > 4096
      || (body.shareId !== undefined && (typeof body.shareId !== "string" || !/^[A-Za-z0-9_-]{6,128}$/.test(body.shareId)))) {
      return identityError(400, "bad-request", "Send a Google sign-in token.");
    }
    const allowed = audiences();
    if (!allowed.length) return identityError(503, "disabled", "Signing in with Google is not set up on this site yet.");
    const limited = await gate([
      { key: `ti-google-ip:${requesterKey(request.headers)}`, limit: 10, windowSeconds: 15 * 60 },
    ]);
    if (limited) return limited;

    let info: TokenInfo | null = null;
    try {
      const response = await fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(body.idToken), { cache: "no-store" });
      info = await response.json() as TokenInfo;
      if (!response.ok) info = null;
    } catch {
      info = null;
    }
    if (!info?.sub || !info.iss || !ISSUERS.has(info.iss)) {
      return identityError(401, "invalid-credentials", "That Google sign-in could not be verified.");
    }
    const aud = info.aud ?? "";
    const azp = info.azp ?? "";
    if (!allowed.includes(aud) && !allowed.includes(azp)) {
      return identityError(401, "invalid-credentials", "That Google sign-in was issued for a different app.");
    }
    const exp = Number(info.exp);
    if (!Number.isFinite(exp) || exp * 1000 <= Date.now()) {
      return identityError(401, "invalid-credentials", "That Google sign-in has expired. Try again.");
    }
    const verified = info.email_verified === true || info.email_verified === "true";
    const email = info.email?.trim().toLowerCase() ?? "";
    if (!email || !verified) {
      return identityError(401, "invalid-credentials", "Google has not verified that email address.");
    }

    const { signInWithGoogle } = await import("@/lib/account-store");
    const linked = await signInWithGoogle({ email, name: info.name, googleId: info.sub });
    if (!linked.ok) return identityError(401, "invalid-credentials", linked.error);

    const outcome = await loginForNativeAccount(linked.email, typeof body.shareId === "string" ? body.shareId : null, body.code);
    if (!outcome.ok && (outcome.error === "two-factor-required" || outcome.error === "two-factor-invalid")) {
      return identityJson({ error: outcome.error, code: outcome.error, message: outcome.message, twoFactorRequired: true }, 401);
    }
    if (outcome.ok) await recordSignIn({ at: new Date().toISOString(), how: "google", email: identityKey(linked.email), ...whereFrom(request.headers) }).catch(() => undefined);
    return fromOutcome(outcome, (value: NativeTokenResponse) => identityJson(value));
  });
}
