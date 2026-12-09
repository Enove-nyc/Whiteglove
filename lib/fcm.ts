/**
 * Firebase Cloud Messaging, HTTP v1, with no SDK (WWB-26).
 *
 * The Admin SDK is far too heavy for a Worker on the free plan, so this does
 * the two things it would do for us, by hand:
 *  1. OAuth: sign a short JWT with the service account's private key
 *     (RS256, WebCrypto — no Node crypto, no library) and swap it at Google's
 *     token endpoint for an access token. The token is cached in the isolate
 *     until a minute before it expires, so a busy isolate signs once an hour.
 *  2. Send: POST one data-only message per device token to messages:send.
 *
 * The service account is the FCM_SERVICE_ACCOUNT_JSON secret (the whole JSON
 * key file). It is never logged, echoed or returned: errors here say what
 * failed, not with what.
 */

const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const DEFAULT_TOKEN_URI = "https://oauth2.googleapis.com/token";

type ServiceAccount = { client_email: string; private_key: string; project_id: string; token_uri?: string };

let cachedAccount: { raw: string; account: ServiceAccount } | null = null;
let cachedKey: { raw: string; key: CryptoKey } | null = null;
let cachedToken: { raw: string; token: string; expiresAt: number } | null = null;

/** The service account, or null when push is not configured here. */
export function fcmServiceAccount(): ServiceAccount | null {
  const raw = process.env.FCM_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  if (cachedAccount?.raw === raw) return cachedAccount.account;
  try {
    const parsed = JSON.parse(raw) as Partial<ServiceAccount>;
    if (!parsed.client_email || !parsed.private_key || !parsed.project_id) return null;
    const account = { client_email: parsed.client_email, private_key: parsed.private_key, project_id: parsed.project_id, token_uri: parsed.token_uri };
    cachedAccount = { raw, account };
    return account;
  } catch {
    return null;
  }
}

export function fcmConfigured(): boolean {
  return fcmServiceAccount() !== null;
}

function base64url(bytes: Uint8Array | string): string {
  const buf = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  let binary = "";
  for (let i = 0; i < buf.length; i += 1) binary += String.fromCharCode(buf[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToDer(pem: string): Uint8Array {
  const body = pem.replace(/-----BEGIN [^-]+-----/, "").replace(/-----END [^-]+-----/, "").replace(/\s+/g, "");
  const binary = atob(body);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

async function signingKey(account: ServiceAccount): Promise<CryptoKey> {
  if (cachedKey?.raw === account.private_key) return cachedKey.key;
  const der = pemToDer(account.private_key);
  const key = await crypto.subtle.importKey(
    "pkcs8", der.buffer.slice(der.byteOffset, der.byteOffset + der.byteLength) as ArrayBuffer,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"],
  );
  cachedKey = { raw: account.private_key, key };
  return key;
}

/** The signed assertion Google's token endpoint swaps for an access token. */
export async function signServiceJwt(account: ServiceAccount, nowSeconds = Math.floor(Date.now() / 1000)): Promise<string> {
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(JSON.stringify({
    iss: account.client_email, scope: SCOPE, aud: account.token_uri || DEFAULT_TOKEN_URI,
    iat: nowSeconds, exp: nowSeconds + 3600,
  }));
  const input = `${header}.${claims}`;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", await signingKey(account), new TextEncoder().encode(input));
  return `${input}.${base64url(new Uint8Array(signature))}`;
}

/** A cached OAuth access token for FCM, or null when push is off or Google said no. */
export async function fcmAccessToken(fetcher: typeof fetch = fetch): Promise<string | null> {
  const account = fcmServiceAccount();
  if (!account) return null;
  const now = Date.now();
  if (cachedToken && cachedToken.raw === account.client_email && cachedToken.expiresAt - 60_000 > now) return cachedToken.token;
  const assertion = await signServiceJwt(account);
  const response = await fetcher(account.token_uri || DEFAULT_TOKEN_URI, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    console.error("[fcm] token exchange failed", response.status);
    return null;
  }
  const data = (await response.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) return null;
  cachedToken = { raw: account.client_email, token: data.access_token, expiresAt: now + (data.expires_in ?? 3600) * 1000 };
  return data.access_token;
}

/** Test hook. */
export function resetFcmCache(): void {
  cachedAccount = null;
  cachedKey = null;
  cachedToken = null;
}

export type FcmData = Record<string, string>;

/**
 * What one send did: "sent"; "invalid" when FCM says this token is dead
 * (UNREGISTERED, or INVALID_ARGUMENT about the token) and it must be
 * forgotten; "failed" for anything else (quota, Google down) — kept, tried
 * again next time.
 */
export type FcmSendOutcome = "sent" | "invalid" | "failed";

export async function sendFcmMessage(
  deviceToken: string, data: FcmData, collapseKey: string, accessToken: string, fetcher: typeof fetch = fetch, ttlSeconds = 86_400,
): Promise<FcmSendOutcome> {
  const account = fcmServiceAccount();
  if (!account) return "failed";
  const response = await fetcher(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    // DATA-ONLY on purpose (push-server-needs.md §3): no notification block,
    // so the app's own handler always runs and builds the notification itself.
    body: JSON.stringify({
      message: { token: deviceToken, data, android: { priority: "HIGH", ttl: String(Math.max(1, Math.min(86_400, Math.floor(ttlSeconds)))) + "s", collapse_key: collapseKey } },
    }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!response) return "failed";
  if (response.ok) return "sent";
  if (response.status === 404) return "invalid";
  if (response.status === 400) {
    const text = await response.text().catch(() => "");
    // A malformed payload is our bug, not a dead token: only drop the token
    // when FCM names the token (or says it is unregistered).
    if (/UNREGISTERED/.test(text) || (/INVALID_ARGUMENT/.test(text) && /registration token|message\.token|token/i.test(text))) return "invalid";
    return "failed";
  }
  if (response.status === 401 || response.status === 403) cachedToken = null;
  return "failed";
}
