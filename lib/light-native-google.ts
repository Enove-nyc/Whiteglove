/**
 * POST /api/native/v1/identity/google on the thin entry, without Next.
 * Same responses as app/api/native/v1/identity/google/route.ts.
 */
import { randomBytes } from "node:crypto";
import { identityKey, normalizeIdentity } from "@/lib/identity";
import { disabledResponse, fromOutcome, gate, guarded, identityError, identityJson, readBody } from "@/lib/native-identity-http";
import { requesterKey } from "@/lib/rate-limit";
import { recordSignIn, whereFrom } from "@/lib/signin-log";
import { loginForNativeAccount } from "@/lib/traveler-identity";
import type { NativeTokenResponse } from "@/types/native-identity";
import { verifyGoogleIdToken } from "@/lib/google-jwks";
import { accountKey, dataKey, getAccountRecord, hasAccountStorage, writeJson } from "@/lib/account-core";

function audiences(): string[] {
  const ids = [process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_ANDROID_CLIENT_ID]
    .flatMap((value) => (value ?? "").split(","))
    .map((value) => value.trim())
    .filter(Boolean);
  return [...new Set(ids)];
}

/** Same account linking as signInWithGoogle in lib/account-store.ts. */
export async function signInWithGoogleLight(input: { email: string; name?: string; googleId: string }) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const identity = normalizeIdentity(input.email);
  if (!identity || identity.kind !== "email") return { ok: false as const, error: "Google did not share a usable email address." };
  const normalized = identity.value;
  const now = new Date().toISOString();

  const existing = await getAccountRecord(normalized);
  if (existing) {
    const record = {
      ...existing,
      name: existing.name || input.name?.trim() || undefined,
      googleLinkedAt: existing.googleLinkedAt ?? now,
      verifiedAt: existing.verifiedAt ?? now,
    };
    delete record.verificationCodeHash;
    delete record.verificationCodeExpiresAt;
    if (!(await writeJson(accountKey(normalized), record))) {
      return { ok: false as const, error: "Could not sign you in just now. Try again." };
    }
    return { ok: true as const, email: normalized, created: false };
  }

  const record = {
    email: normalized,
    identityKind: "email" as const,
    name: input.name?.trim() || undefined,
    salt: randomBytes(16).toString("hex"),
    passwordHash: randomBytes(32).toString("hex"),
    noPasswordYet: true,
    createdAt: now,
    googleLinkedAt: now,
    verifiedAt: now,
  };
  if (!(await writeJson(accountKey(normalized), record))) {
    return { ok: false as const, error: "Could not create your account just now. Try again." };
  }
  await writeJson(dataKey(normalized), { route: [], favorites: [], updatedAt: now });
  return { ok: true as const, email: normalized, created: true };
}

export async function serveNativeGoogle(request: Request): Promise<Response> {
  const off = disabledResponse();
  if (off) return off;
  return guarded(async () => {
    const body = await readBody<{ idToken?: unknown; shareId?: unknown; code?: unknown }>(request, 8192);
    if (!body || typeof body.idToken !== "string" || body.idToken.length < 20 || body.idToken.length > 4096
      || (body.shareId !== undefined && (typeof body.shareId !== "string" || !/^[A-Za-z0-9_-]{6,128}$/.test(body.shareId)))) {
      return identityError(400, "bad-request", "Send a Google sign-in token.");
    }
    const allowed = audiences();
    if (!allowed.length) return identityError(503, "disabled", "Signing in with Google is not set up on this site yet.");
    const limited = await gate([
      { key: "ti-google-ip:" + requesterKey(request.headers), limit: 10, windowSeconds: 15 * 60 },
    ]);
    if (limited) return limited;

    const checked = await verifyGoogleIdToken(body.idToken, allowed).catch(() => ({ ok: false as const, reason: "invalid" as const }));
    if (!checked.ok) {
      if (checked.reason === "audience") return identityError(401, "invalid-credentials", "That Google sign-in was issued for a different app.");
      if (checked.reason === "expired") return identityError(401, "invalid-credentials", "That Google sign-in has expired. Try again.");
      return identityError(401, "invalid-credentials", "That Google sign-in could not be verified.");
    }
    const info = checked.claims;
    if (!info.sub || !info.iss) {
      return identityError(401, "invalid-credentials", "That Google sign-in could not be verified.");
    }
    const verified = info.email_verified === true || info.email_verified === "true";
    const email = info.email?.trim().toLowerCase() ?? "";
    if (!email || !verified) {
      return identityError(401, "invalid-credentials", "Google has not verified that email address.");
    }

    const linked = await signInWithGoogleLight({ email, name: info.name, googleId: info.sub });
    if (!linked.ok) return identityError(401, "invalid-credentials", linked.error);

    const outcome = await loginForNativeAccount(linked.email, typeof body.shareId === "string" ? body.shareId : null, body.code);
    if (!outcome.ok && (outcome.error === "two-factor-required" || outcome.error === "two-factor-invalid")) {
      return identityJson({ error: outcome.error, code: outcome.error, message: outcome.message, twoFactorRequired: true }, 401);
    }
    if (outcome.ok) await recordSignIn({ at: new Date().toISOString(), how: "google", email: identityKey(linked.email), ...whereFrom(request.headers) }).catch(() => undefined);
    return fromOutcome(outcome, (value: NativeTokenResponse) => identityJson(value));
  });
}
