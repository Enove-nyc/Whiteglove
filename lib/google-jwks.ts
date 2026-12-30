/**
 * Local verification of Google ID tokens against Google's JWKS.
 * No tokeninfo network call.
 */

const JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const ISSUERS = new Set(["accounts.google.com", "https://accounts.google.com"]);
const SKEW_SECONDS = 60;

type Jwk = JsonWebKey & { kid?: string; alg?: string; use?: string };
type Jwks = { keys: Jwk[] };

let isolateJwks: { keys: Jwk[]; expiresAt: number } | null = null;

export type GoogleIdClaims = {
  iss?: string;
  aud?: string;
  azp?: string;
  exp?: number;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
  sub?: string;
};

function decodePart(part: string): Uint8Array {
  const padded = part.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((part.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function jsonPart<T>(part: string): T | null {
  try {
    return JSON.parse(new TextDecoder().decode(decodePart(part))) as T;
  } catch {
    return null;
  }
}

function maxAgeSeconds(header: string | null): number {
  const match = /max-age=(\d+)/i.exec(header ?? "");
  if (!match) return 300;
  return Math.max(60, Number(match[1]));
}

async function readCacheApi(): Promise<{ keys: Jwk[]; expiresAt: number } | null> {
  try {
    const cache = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
    if (!cache) return null;
    const hit = await cache.match(JWKS_URL);
    if (!hit) return null;
    const body = await hit.json() as { keys?: Jwk[]; expiresAt?: number };
    if (!Array.isArray(body.keys) || typeof body.expiresAt !== "number" || body.expiresAt <= Date.now()) return null;
    return { keys: body.keys, expiresAt: body.expiresAt };
  } catch {
    return null;
  }
}

async function writeCacheApi(value: { keys: Jwk[]; expiresAt: number }): Promise<void> {
  try {
    const cache = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
    if (!cache) return;
    const ttl = Math.max(1, Math.ceil((value.expiresAt - Date.now()) / 1000));
    await cache.put(JWKS_URL, new Response(JSON.stringify(value), {
      headers: { "content-type": "application/json", "cache-control": "max-age=" + ttl },
    }));
  } catch {
    /* Cache API is optional */
  }
}

async function fetchJwks(): Promise<Jwk[]> {
  const response = await fetch(JWKS_URL, { cache: "no-store" });
  if (!response.ok) throw new Error("jwks");
  const body = await response.json() as Jwks;
  const keys = Array.isArray(body.keys) ? body.keys : [];
  const stored = { keys, expiresAt: Date.now() + maxAgeSeconds(response.headers.get("cache-control")) * 1000 };
  isolateJwks = stored;
  await writeCacheApi(stored);
  return keys;
}

async function loadJwks(force: boolean): Promise<Jwk[]> {
  if (!force && isolateJwks && isolateJwks.expiresAt > Date.now()) return isolateJwks.keys;
  if (!force) {
    const cached = await readCacheApi();
    if (cached) {
      isolateJwks = cached;
      return cached.keys;
    }
  }
  return fetchJwks();
}

async function verifyRs256(jwk: Jwk, signed: string, signature: Uint8Array): Promise<boolean> {
  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature as BufferSource, new TextEncoder().encode(signed));
}

export type GoogleVerifyResult =
  | { ok: true; claims: GoogleIdClaims }
  | { ok: false; reason: "invalid" | "audience" | "expired" };

export async function verifyGoogleIdToken(idToken: string, allowed: string[], now = Date.now()): Promise<GoogleVerifyResult> {
  const parts = idToken.split(".");
  if (parts.length !== 3) return { ok: false, reason: "invalid" };
  const header = jsonPart<{ alg?: string; kid?: string }>(parts[0]);
  const claims = jsonPart<GoogleIdClaims>(parts[1]);
  if (!header || !claims || header.alg !== "RS256" || !header.kid) return { ok: false, reason: "invalid" };

  let keys = await loadJwks(false).catch(() => [] as Jwk[]);
  let jwk = keys.find((key) => key.kid === header.kid);
  if (!jwk) {
    keys = await loadJwks(true).catch(() => [] as Jwk[]);
    jwk = keys.find((key) => key.kid === header.kid);
  }
  if (!jwk) return { ok: false, reason: "invalid" };

  let signature: Uint8Array;
  try {
    signature = decodePart(parts[2]);
  } catch {
    return { ok: false, reason: "invalid" };
  }
  const ok = await verifyRs256(jwk, parts[0] + "." + parts[1], signature).catch(() => false);
  if (!ok) return { ok: false, reason: "invalid" };

  if (!claims.iss || !ISSUERS.has(claims.iss)) return { ok: false, reason: "invalid" };
  const aud = claims.aud ?? "";
  const azp = claims.azp ?? "";
  if (!allowed.includes(aud) && !allowed.includes(azp)) return { ok: false, reason: "audience" };
  const exp = Number(claims.exp);
  if (!Number.isFinite(exp) || exp + SKEW_SECONDS <= now / 1000) return { ok: false, reason: "expired" };
  if (!claims.sub) return { ok: false, reason: "invalid" };
  return { ok: true, claims };
}

/** Test hook: replace the isolate cache. */
export function resetGoogleJwksCache(): void {
  isolateJwks = null;
}
