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
 * The service account is the FIREBASE_SERVICE_ACCOUNT_JSON secret (the whole
 * JSON key file, project white-glove-itineraries), or the older
 * FCM_SERVICE_ACCOUNT_JSON secret, which production already holds. It is never
 * logged, echoed or returned: errors here say what failed, not with what.
 *
 * The OAuth access token is cached in the isolate and in Upstash, until a
 * margin before it expires, so a cold isolate reuses a token another isolate
 * minted and the RS256 signature is made only on a refresh.
 */

const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const DEFAULT_TOKEN_URI = "https://oauth2.googleapis.com/token";

type ServiceAccount = { client_email: string; private_key: string; project_id: string; token_uri?: string };

/** The Firebase project the app's google-services.json belongs to. */
export const FCM_PROJECT_ID = "white-glove-itineraries";
/** Refresh the access token this long before Google expires it. */
export const TOKEN_EXPIRY_MARGIN_MS = 5 * 60_000;

let cachedAccount: { raw: string; account: ServiceAccount | null } | null = null;
let cachedKey: { raw: string; key: CryptoKey } | null = null;
let cachedToken: { raw: string; token: string; expiresAt: number } | null = null;
/** Count of RS256 signatures made in this isolate. Test and measurement hook. */
export let fcmSignCount = 0;

/** The raw secret: FIREBASE_SERVICE_ACCOUNT_JSON first, then FCM_SERVICE_ACCOUNT_JSON. */
function rawServiceAccount(): string | undefined {
  const primary = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (primary) return primary;
  const legacy = process.env.FCM_SERVICE_ACCOUNT_JSON?.trim();
  return legacy || undefined;
}

/**
 * The service account, or null when push is not configured here or the secret
 * is not a usable key: JSON with client_email, a PEM private key and the
 * project id white-glove-itineraries.
 */
export function fcmServiceAccount(): ServiceAccount | null {
  const raw = rawServiceAccount();
  if (!raw) return null;
  if (cachedAccount?.raw === raw) return cachedAccount.account;
  let account: ServiceAccount | null = null;
  try {
    const parsed = JSON.parse(raw) as Partial<ServiceAccount>;
    const pem = typeof parsed.private_key === "string" ? parsed.private_key.replace(/\\n/g, "\n") : "";
    if (parsed.client_email && parsed.project_id === FCM_PROJECT_ID && /-----BEGIN (RSA )?PRIVATE KEY-----/.test(pem) && /-----END (RSA )?PRIVATE KEY-----/.test(pem)) {
      account = { client_email: parsed.client_email, private_key: pem, project_id: parsed.project_id, token_uri: parsed.token_uri };
    }
  } catch {
    account = null;
  }
  cachedAccount = { raw, account };
  return account;
}

/** True only when FCM credentials are present and valid (see fcmServiceAccount). */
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
  fcmSignCount += 1;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", await signingKey(account), new TextEncoder().encode(input));
  return `${input}.${base64url(new Uint8Array(signature))}`;
}

/* ---- shared token cache (Upstash) ------------------------------------------ */

type SharedToken = { token: string; expiresAt: number };

async function tokenCacheKey(account: ServiceAccount): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(account.client_email + "|" + account.private_key.slice(-64)));
  const hex = [...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
  return "white-glove:fcm:oauth:" + hex;
}

async function upstash(command: (string | number)[]): Promise<unknown> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return undefined;
  try {
    const response = await fetch(url.replace(/\/$/, ""), {
      method: "POST", body: JSON.stringify(command),
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      cache: "no-store", signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return undefined;
    return ((await response.json()) as { result?: unknown }).result;
  } catch {
    return undefined;
  }
}

async function readSharedToken(account: ServiceAccount, now: number): Promise<SharedToken | null> {
  const raw = await upstash(["GET", await tokenCacheKey(account)]);
  if (typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SharedToken>;
    if (typeof parsed.token === "string" && typeof parsed.expiresAt === "number" && parsed.expiresAt - TOKEN_EXPIRY_MARGIN_MS > now) {
      return { token: parsed.token, expiresAt: parsed.expiresAt };
    }
  } catch { /* ignore a damaged row */ }
  return null;
}

async function writeSharedToken(account: ServiceAccount, value: SharedToken, now: number): Promise<void> {
  const ttl = Math.floor((value.expiresAt - TOKEN_EXPIRY_MARGIN_MS - now) / 1000);
  if (ttl <= 0) return;
  await upstash(["SET", await tokenCacheKey(account), JSON.stringify(value), "EX", ttl]);
}

async function dropSharedToken(account: ServiceAccount): Promise<void> {
  await upstash(["DEL", await tokenCacheKey(account)]);
}

let refreshing: Promise<string | null> | null = null;

/**
 * A cached OAuth access token for FCM, or null when push is off or Google said no.
 * Order: isolate cache, then Upstash, then a refresh (sign + token exchange).
 */
export async function fcmAccessToken(fetcher: typeof fetch = fetch, options: { skipShared?: boolean } = {}): Promise<string | null> {
  const account = fcmServiceAccount();
  if (!account) return null;
  const now = Date.now();
  const id = account.client_email;
  if (!options.skipShared && cachedToken && cachedToken.raw === id && cachedToken.expiresAt - TOKEN_EXPIRY_MARGIN_MS > now) return cachedToken.token;
  if (refreshing) return refreshing;
  refreshing = (async () => {
    if (!options.skipShared) {
      const shared = await readSharedToken(account, Date.now());
      if (shared) {
        cachedToken = { raw: id, token: shared.token, expiresAt: shared.expiresAt };
        return shared.token;
      }
    }
    try {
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
      const expiresAt = Date.now() + (data.expires_in ?? 3600) * 1000;
      cachedToken = { raw: id, token: data.access_token, expiresAt };
      await writeSharedToken(account, { token: data.access_token, expiresAt }, Date.now());
      return data.access_token;
    } catch {
      console.error("[fcm] token refresh failed");
      return null;
    }
  })().finally(() => { refreshing = null; });
  return refreshing;
}

/** Forget the cached access token everywhere (Google answered 401/403). */
export async function forgetFcmAccessToken(): Promise<void> {
  const account = fcmServiceAccount();
  cachedToken = null;
  if (account) await dropSharedToken(account);
}

/** Test hook. */
export function resetFcmCache(): void {
  cachedAccount = null;
  cachedKey = null;
  cachedToken = null;
  fcmSignCount = 0;
}

/** Test hook: forget only the isolate's token, as a cold isolate would. */
export function forgetIsolateFcmToken(): void {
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

export type FcmSendOptions = {
  /** Ask FCM to validate the message without delivering it (validate_only). */
  validateOnly?: boolean;
  /** android.notification.channel_id, used only when a notification block is sent. */
  channelId?: string;
  notification?: { title: string; body: string };
};

export async function sendFcmMessage(
  deviceToken: string, data: FcmData, collapseKey: string, accessToken: string, fetcher: typeof fetch = fetch, ttl = "86400s", options: FcmSendOptions = {},
): Promise<FcmSendOutcome> {
  const account = fcmServiceAccount();
  if (!account) return "failed";
  const android: Record<string, unknown> = { priority: "HIGH", ttl, collapse_key: collapseKey };
  if (options.notification && options.channelId) android.notification = { channel_id: options.channelId };
  const message: Record<string, unknown> = { token: deviceToken, data, android };
  if (options.notification) message.notification = options.notification;
  const response = await fetcher("https://fcm.googleapis.com/v1/projects/" + encodeURIComponent(account.project_id) + "/messages:send", {
    method: "POST",
    headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
    // DATA-ONLY on purpose (push-server-needs.md section 3): no notification block,
    // so the app's own handler always runs and builds the notification itself,
    // honoring the traveler's settings. The sender and text travel in data.
    body: JSON.stringify(options.validateOnly ? { validate_only: true, message } : { message }),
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
  if (response.status === 401 || response.status === 403) await forgetFcmAccessToken();
  return "failed";
}

/**
 * Production post-deploy check: proves the stored credentials can mint a token
 * and that FCM accepts it, without delivering anything. Sends a validate_only
 * message to a made-up device token; FCM answers 400 INVALID_ARGUMENT ("not a
 * valid FCM registration token") when auth is good, and 401/403 when it is not.
 * Returns statuses and counts only, never the key or the access token.
 */
export async function checkFcmAuth(fetcher: typeof fetch = fetch): Promise<{ configured: boolean; tokenOk: boolean; refreshed: boolean; fcmStatus: number | null; authOk: boolean; signs: number }> {
  if (!fcmConfigured()) return { configured: false, tokenOk: false, refreshed: false, fcmStatus: null, authOk: false, signs: 0 };
  const before = fcmSignCount;
  // Always mint a fresh token, so the check tests the key itself, not a cached token.
  const access = await fcmAccessToken(fetcher, { skipShared: true });
  const signs = fcmSignCount - before;
  if (!access) return { configured: true, tokenOk: false, refreshed: signs > 0, fcmStatus: null, authOk: false, signs };
  const account = fcmServiceAccount()!;
  const response = await fetcher("https://fcm.googleapis.com/v1/projects/" + encodeURIComponent(account.project_id) + "/messages:send", {
    method: "POST",
    headers: { Authorization: "Bearer " + access, "Content-Type": "application/json" },
    body: JSON.stringify({ validate_only: true, message: { token: "wgi-validate-only-not-a-device", data: { type: "chat" }, android: { priority: "HIGH" } } }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!response) return { configured: true, tokenOk: true, refreshed: signs > 0, fcmStatus: null, authOk: false, signs };
  const text = response.ok ? "" : await response.text().catch(() => "");
  const authOk = response.ok || (response.status === 400 && /registration token/i.test(text));
  return { configured: true, tokenOk: true, refreshed: signs > 0, fcmStatus: response.status, authOk, signs };
}
