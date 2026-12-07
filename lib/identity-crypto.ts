/**
 * Small, CPU-cheap crypto for traveler identity, on WebCrypto only (fast on
 * Workers; no bcrypt/scrypt/PBKDF2 — the secrets here are random, not human
 * passwords, so one HMAC is enough). Personal codes and refresh tokens are
 * stored only as keyed hashes; comparisons are constant time.
 */

const encoder = new TextEncoder();

export function identitySecret(): string {
  const configured = process.env.WGI_IDENTITY_SECRET?.trim() || process.env.WHITE_GLOVE_SESSION_SECRET?.trim() || process.env.ADMIN_PASSWORD?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV !== "production") return "white-glove-development-identity-secret";
  throw new Error("WGI_IDENTITY_SECRET (or WHITE_GLOVE_SESSION_SECRET) must be set in production.");
}

const hmacKeys = new Map<string, Promise<CryptoKey>>();
function hmacKey(label: string): Promise<CryptoKey> {
  const secret = identitySecret();
  const id = label + "\u0000" + secret;
  let key = hmacKeys.get(id);
  if (!key) {
    // Domain-separated sub-key per use: a code hash can never verify as a token.
    key = crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
      .then((root) => crypto.subtle.sign("HMAC", root, encoder.encode("wgi-identity:" + label)))
      .then((derived) => crypto.subtle.importKey("raw", derived, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]));
    hmacKeys.set(id, key);
  }
  return key;
}

export function toHex(bytes: ArrayBuffer | Uint8Array): string {
  return Array.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
export function b64url(bytes: Uint8Array): string {
  let s = ""; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function fromB64url(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(value)) return null;
  try {
    const s = atob(value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  } catch { return null; }
}

export async function sha256Hex(value: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}
export async function hmacHex(label: string, value: string): Promise<string> {
  return toHex(await crypto.subtle.sign("HMAC", await hmacKey(label), encoder.encode(value)));
}
export function randomBytes(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n));
}
export function randomHex(n: number): string { return toHex(randomBytes(n)); }

/** Constant-time string equality (same length required, no early exit). */
export function safeEqual(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** `prefix.payload.sig` — payload is JSON, sig is HMAC over `prefix.payload`. */
export async function signToken(prefix: string, payload: Record<string, unknown>): Promise<string> {
  const body = b64url(encoder.encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey("token:" + prefix), encoder.encode(prefix + "." + body)));
  return `${prefix}.${body}.${b64url(sig)}`;
}
export async function verifyToken<T>(prefix: string, token: string | null | undefined): Promise<T | null> {
  if (!token || token.length > 2048) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== prefix) return null;
  const sig = fromB64url(parts[2]);
  if (!sig || sig.length !== 32) return null;
  // subtle.verify compares in constant time.
  const ok = await crypto.subtle.verify("HMAC", await hmacKey("token:" + prefix), sig as BufferSource, encoder.encode(prefix + "." + parts[1]));
  if (!ok) return null;
  const raw = fromB64url(parts[1]);
  if (!raw) return null;
  try { return JSON.parse(new TextDecoder().decode(raw)) as T; } catch { return null; }
}

/* ---- personal codes ---------------------------------------------------- */

/** Crockford base32: no I, L, O, U — easy to read aloud and type. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const PERSONAL_CODE_LENGTH = 10; // 50 bits

export function generatePersonalCode(): string {
  // 32 symbols divide 256 evenly, so `byte & 31` is unbiased.
  return Array.from(randomBytes(PERSONAL_CODE_LENGTH), (b) => ALPHABET[b & 31]).join("");
}
/** Case, spaces and dashes ignored; O→0, I/L→1. Null when it cannot be a personal code. */
export function normalizePersonalCode(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 40) return null;
  const value = input.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return new RegExp(`^[${ALPHABET}]{${PERSONAL_CODE_LENGTH}}$`).test(value) ? value : null;
}
export function formatPersonalCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}`;
}
/** A trip/traveler share token is 12+ mixed-case base64url; a personal code is 10 Crockford symbols. */
export function looksLikePersonalCode(input: string): boolean {
  const trimmed = input.trim();
  return /^[0-9A-Za-z]{4}-?[0-9A-Za-z]{4}-?[0-9A-Za-z]{2}$/.test(trimmed) && (trimmed.includes("-") || trimmed === trimmed.toUpperCase()) && normalizePersonalCode(trimmed) !== null;
}

/* ---- sealing a code so the organizer can show it again --------------------- */

let sealKey: Promise<CryptoKey> | null = null;
let sealSecret = "";
async function aesKey(): Promise<CryptoKey> {
  const secret = identitySecret();
  if (!sealKey || sealSecret !== secret) {
    sealSecret = secret;
    sealKey = hmacKey("seal").then(async (k) => {
      const raw = await crypto.subtle.sign("HMAC", k, encoder.encode("aes-gcm-256"));
      return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
    });
  }
  return sealKey;
}
export async function sealText(plain: string, context: string): Promise<string> {
  const iv = randomBytes(12);
  const out = await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource, additionalData: encoder.encode(context) }, await aesKey(), encoder.encode(plain));
  return `${b64url(iv)}.${b64url(new Uint8Array(out))}`;
}
export async function openText(sealed: string, context: string): Promise<string | null> {
  const [ivPart, dataPart] = sealed.split(".");
  const iv = fromB64url(ivPart ?? ""); const data = fromB64url(dataPart ?? "");
  if (!iv || !data) return null;
  try {
    const out = await crypto.subtle.decrypt({ name: "AES-GCM", iv: iv as BufferSource, additionalData: encoder.encode(context) }, await aesKey(), data as BufferSource);
    return new TextDecoder().decode(out);
  } catch { return null; }
}
