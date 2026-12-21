/**
 * Server-side account sessions (security follow-up, Tester #567 B1).
 *
 * The account cookie used to be only the signed email, so a copy of it kept
 * working for its full 30 days even after the person logged out. A new cookie
 * carries a random session id:
 *
 *   encodeURIComponent(email).sid_<32 hex>.<signature>
 *
 * The signature covers the email AND the session id, so a session id cannot be
 * swapped or dropped without breaking it. The id is stored in the Upstash
 * store the site already uses; logout deletes it, and a deleted id is refused
 * from then on. Other devices have their own ids and stay signed in.
 *
 * Older cookies (encodeURIComponent(email).<signature>) keep working until that
 * account logs out. Logout also writes a legacy-off marker for the account,
 * so every old-format cookie for it is refused afterwards. The marker lasts
 * 31 days, longer than any old cookie can live (30-day Max-Age). Old cookies
 * are upgraded to a new-format cookie on the first answer that goes through
 * the middleware, so in practice few old cookies remain.
 *
 * Checking happens once per request, at the two entry points (the Worker and
 * the Next middleware). A revoked cookie is removed from the Cookie header
 * before anything else reads it, so every existing synchronous reader sees a
 * signed-out visitor. The crypto here is Web Crypto only, so the same code
 * runs in the Worker, the middleware and Node.
 *
 * If the store cannot be reached, a cookie with a valid signature is treated
 * as signed in (fail open): an Upstash outage must not sign everybody out.
 * A deployment with no store configured keeps the old stateless behavior.
 */

export const ACCOUNT_COOKIE = "white_glove_account";
const SESSION_SECONDS = 31 * 24 * 60 * 60;
const SID_PREFIX = "sid_";

export type ParsedAccountCookie =
  | { kind: "legacy"; email: string }
  | { kind: "session"; email: string; sid: string };

function sessionSecret(): string | null {
  const configured = process.env.WHITE_GLOVE_SESSION_SECRET?.trim() || process.env.ADMIN_PASSWORD?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV !== "production") return "white-glove-development-secret";
  return null;
}

function storeConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}

function toBase64Url(bytes: ArrayBuffer): string {
  let binary = "";
  for (const b of new Uint8Array(bytes)) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Imported HMAC keys, kept per isolate so each request does not import again (CPU).
const hmacKeys = new Map<string, Promise<CryptoKey>>();
function hmacKey(secret: string): Promise<CryptoKey> {
  let key = hmacKeys.get(secret);
  if (!key) {
    key = crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    hmacKeys.set(secret, key);
  }
  return key;
}

async function sign(message: string, secret: string): Promise<string> {
  const key = await hmacKey(secret);
  return toBase64Url(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function sessionKey(sid: string): string {
  return "wgi:acct-session:" + sid;
}

async function legacyOffKey(email: string): Promise<string> {
  return "wgi:acct-legacy-off:" + (await sha256Hex(email));
}

function newSid(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** One Upstash REST command. Throws when the store is unreachable or answers an error. */
async function command(args: (string | number)[]): Promise<unknown> {
  const config = storeConfig();
  if (!config) throw new Error("no store");
  const response = await fetch(config.url, {
    method: "POST",
    body: JSON.stringify(args),
    headers: { Authorization: "Bearer " + config.token, "Content-Type": "application/json" },
    cache: "no-store",
  });
  if (!response.ok) throw new Error("store " + response.status);
  const body = (await response.json()) as { result?: unknown; error?: string };
  if (body.error) throw new Error("store error");
  return body.result ?? null;
}

/** Verify the signature of either cookie format. Null when it is not a valid account cookie. */
export async function parseAccountCookie(value?: string | null): Promise<ParsedAccountCookie | null> {
  if (!value) return null;
  const secret = sessionSecret();
  if (!secret) return null;
  const parts = value.split(".");
  let parsed: ParsedAccountCookie;
  let signature: string;
  let message: string;
  const marker = parts.length >= 3 ? parts[parts.length - 2] : "";
  if (marker.startsWith(SID_PREFIX)) {
    const sid = marker.slice(SID_PREFIX.length);
    if (!/^[0-9a-f]{32}$/.test(sid)) return null;
    signature = parts[parts.length - 1];
    let email: string;
    try {
      email = decodeURIComponent(parts.slice(0, -2).join(".")).trim().toLowerCase();
    } catch {
      return null;
    }
    if (!email || !signature) return null;
    parsed = { kind: "session", email, sid };
    message = email + "\nsession:" + sid;
  } else {
    const separator = value.lastIndexOf(".");
    if (separator <= 0) return null;
    signature = value.slice(separator + 1);
    let email: string;
    try {
      email = decodeURIComponent(value.slice(0, separator)).trim().toLowerCase();
    } catch {
      return null;
    }
    if (!email || !signature) return null;
    parsed = { kind: "legacy", email };
    message = email;
  }
  const expected = await sign(message, secret);
  return sameString(signature, expected) ? parsed : null;
}

/**
 * Mint a new-format cookie and record its session id. Falls back to the old
 * format when there is no store, or the store cannot be written, so signing
 * in never fails because of the session store.
 */
export async function mintAccountCookie(email: string): Promise<string> {
  const secret = sessionSecret();
  if (!secret) throw new Error("Cannot create an account session: WHITE_GLOVE_SESSION_SECRET (or ADMIN_PASSWORD) is not set.");
  const normalized = email.trim().toLowerCase();
  if (storeConfig()) {
    const sid = newSid();
    try {
      await command(["SET", sessionKey(sid), normalized, "EX", SESSION_SECONDS]);
      const signature = await sign(normalized + "\nsession:" + sid, secret);
      return encodeURIComponent(normalized) + "." + SID_PREFIX + sid + "." + signature;
    } catch {
      /* fall through to the old format */
    }
  }
  return encodeURIComponent(normalized) + "." + (await sign(normalized, secret));
}

/** Read the account cookie out of a Cookie header. */
export function accountCookieFromHeader(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(ACCOUNT_COOKIE + "=")) {
      let value = trimmed.slice(ACCOUNT_COOKIE.length + 1);
      if (value.charCodeAt(0) === 0x22) value = value.slice(1, -1);
      // Decode once, as Next does (lib/cookie-header.ts). The browser sends the
      // encoded email's "%40" as "%2540"; without this decode the signature
      // check fails, logout never revokes, and the guard never sees a session.
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }
  return null;
}

export type AccountCookieCheck = { present: boolean; revoked: boolean; legacy: boolean; email: string | null };

/** Is this cookie revoked (session id deleted, or old format after the account logged out)? */
export async function checkAccountCookie(value: string | null): Promise<AccountCookieCheck> {
  if (!value) return { present: false, revoked: false, legacy: false, email: null };
  const parsed = await parseAccountCookie(value);
  if (!parsed) return { present: true, revoked: false, legacy: false, email: null };
  if (!storeConfig()) return { present: true, revoked: false, legacy: parsed.kind === "legacy", email: parsed.email };
  try {
    if (parsed.kind === "session") {
      const stored = await command(["GET", sessionKey(parsed.sid)]);
      return { present: true, revoked: stored !== parsed.email, legacy: false, email: parsed.email };
    }
    const off = await command(["GET", await legacyOffKey(parsed.email)]);
    return { present: true, revoked: off != null, legacy: true, email: parsed.email };
  } catch {
    return { present: true, revoked: false, legacy: parsed.kind === "legacy", email: parsed.email };
  }
}

/** Logout: revoke the presented session id and switch old-format cookies off for this account. */
export async function revokeAccountCookie(value: string | null): Promise<void> {
  if (!value || !storeConfig()) return;
  const parsed = await parseAccountCookie(value);
  if (!parsed) return;
  try {
    if (parsed.kind === "session") await command(["DEL", sessionKey(parsed.sid)]);
    await command(["SET", await legacyOffKey(parsed.email), "1", "EX", SESSION_SECONDS]);
  } catch {
    /* the cookie is cleared in the browser regardless */
  }
}

/** The Cookie header without the account cookie. */
export function withoutAccountCookie(header: string | null): string {
  if (!header) return "";
  return header
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part && !part.startsWith(ACCOUNT_COOKIE + "="))
    .join("; ");
}

/**
 * Entry-point check. Returns the request unchanged, or a copy whose Cookie
 * header no longer carries a revoked account cookie. upgradeEmail is set when
 * the request carried a valid old-format cookie that should be re-issued.
 */
export async function guardAccountCookie(request: Request): Promise<{ request: Request; revoked: boolean; upgradeEmail: string | null }> {
  const header = request.headers.get("cookie");
  const value = accountCookieFromHeader(header);
  if (!value) return { request, revoked: false, upgradeEmail: null };
  const check = await checkAccountCookie(value);
  if (check.revoked) {
    const headers = new Headers(request.headers);
    const rest = withoutAccountCookie(header);
    if (rest) headers.set("cookie", rest);
    else headers.delete("cookie");
    return { request: new Request(request, { headers }), revoked: true, upgradeEmail: null };
  }
  return { request, revoked: false, upgradeEmail: check.legacy && check.email ? check.email : null };
}

/** A Set-Cookie value that upgrades an old-format cookie to a new-format one, or null if no session could be stored. */
export async function upgradedAccountCookie(email: string): Promise<string | null> {
  const value = await mintAccountCookie(email);
  const parsed = await parseAccountCookie(value);
  if (!parsed || parsed.kind !== "session") return null;
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return ACCOUNT_COOKIE + "=" + value + "; Path=/; Max-Age=" + 60 * 60 * 24 * 30 + "; HttpOnly; SameSite=Lax" + secure;
}

/** Does a response already set or clear the account cookie (login, logout, a deleted account)? Then no upgrade is added. */
export function responseSetsAccountCookie(response: Response): boolean {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  let list: string[];
  if (typeof headers.getSetCookie === "function") list = headers.getSetCookie();
  else {
    // No getSetCookie: one joined header. Split only before a new "name=".
    list = (response.headers.get("set-cookie") ?? "").split(/,\s*(?=[^;,=\s]+=)/);
  }
  return list.some((line) => line.trim().startsWith(ACCOUNT_COOKIE + "="));
}
