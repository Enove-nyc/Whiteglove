import { createHmac, timingSafeEqual } from "crypto";

const cookieName = "white_glove_account";

/**
 * The secret every account session cookie is signed with.
 *
 * Returns null when the deployment has no real secret. The fallback used to be
 * a constant string compiled into the source, which meant a production deploy
 * with neither variable set signed every `white_glove_account` cookie with a
 * value anybody could read here and forge offline. This fails closed instead,
 * exactly as `secure-access.ts` does for the admin cookie: with no secret, no
 * session is minted and none validates. The dev constant survives only outside
 * production, for local work.
 */
function secret(): string | null {
  const configured = process.env.WHITE_GLOVE_SESSION_SECRET?.trim() || process.env.ADMIN_PASSWORD?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV !== "production") return "white-glove-development-secret";
  return null;
}

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export function createAccountSession(email: string) {
  const key = secret();
  // Fail closed rather than mint a cookie signed with a guessable constant.
  if (!key) throw new Error("Cannot create an account session: WHITE_GLOVE_SESSION_SECRET (or ADMIN_PASSWORD) is not set.");
  const normalized = normalizeEmail(email);
  const signature = createHmac("sha256", key).update(normalized).digest("base64url");
  return `${encodeURIComponent(normalized)}.${signature}`;
}

export function parseAccountSession(value?: string) {
  if (!value) return null;
  // Split on the LAST "." — the signature is base64url (no dots), but the
  // encoded email keeps its dots (e.g. "gmail.com"), so splitting on the first
  // "." would slice the email apart and never validate.
  //
  // A newer cookie carries a session id before the signature:
  // encodedEmail.sid_<32 hex>.signature, signed over email + session id. Whether
  // that session was revoked is checked once per request at the entry points
  // (lib/account-session-revocation.ts), which drop a revoked cookie before it
  // reaches here.
  let encodedEmail: string;
  let signature: string;
  let sid: string | null = null;
  const parts = value.split(".");
  const marker = parts.length >= 3 ? parts[parts.length - 2] : "";
  if (marker.startsWith("sid_")) {
    sid = marker.slice(4);
    if (!/^[0-9a-f]{32}$/.test(sid)) return null;
    encodedEmail = parts.slice(0, -2).join(".");
    signature = parts[parts.length - 1];
  } else {
    const separator = value.lastIndexOf(".");
    if (separator <= 0) return null;
    encodedEmail = value.slice(0, separator);
    signature = value.slice(separator + 1);
  }
  if (!encodedEmail || !signature) return null;
  let email: string;
  try {
    email = decodeURIComponent(encodedEmail);
  } catch {
    return null;
  }
  const key = secret();
  // No secret, no valid session — nobody is authenticated rather than everybody.
  if (!key) return null;
  const signed = sid ? normalizeEmail(email) + "\nsession:" + sid : normalizeEmail(email);
  const expected = createHmac("sha256", key).update(signed).digest("base64url");
  if (signature.length !== expected.length) return null;
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  return normalizeEmail(email);
}

export function accountCookieName() {
  return cookieName;
}
