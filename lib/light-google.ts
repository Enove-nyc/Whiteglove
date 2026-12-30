/**
 * Google sign-in start and callback, answered by the thin entry without Next.
 * Behavior matches app/api/account/google/start and callback.
 */
import { createHash, randomBytes } from "node:crypto";
import { PENDING_COOKIE, authorizeUrl, callbackUrl, claimsFromIdToken, googleConfig, identityFrom, TOKEN_ENDPOINT } from "@/lib/google-signin";
import { rateLimit, requesterKey, tooManyMessage } from "@/lib/rate-limit";
import { siteOrigin } from "@/lib/seo";
import { publicUrl } from "@/lib/public-origin";
import { accountCookieName, createRevocableSessionCookie, hasAccountStorage } from "@/lib/account-core";

type Pending = { state: string; nonce: string; verifier: string; next: string; redirectUri: string };

function cookieValue(header: string | null, name: string): string | undefined {
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

function pendingCookie(value: string): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return PENDING_COOKIE + "=" + encodeURIComponent(value) + "; Path=/; Max-Age=600; HttpOnly; SameSite=lax" + secure;
}

function clearPendingCookie(): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return PENDING_COOKIE + "=; Path=/; Max-Age=0; HttpOnly; SameSite=lax" + secure;
}

function redirect(location: string, cookies: string[] = []): Response {
  const headers = new Headers({ location });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(null, { status: 307, headers });
}

function back(request: Request, problem: string): Response {
  const url = publicUrl(request, "/login");
  url.searchParams.set("google", problem);
  return redirect(url.toString(), [clearPendingCookie()]);
}

export function isLightGoogleRequest(request: Request): boolean {
  if (request.method !== "GET") return false;
  let path = "";
  try { path = new URL(request.url).pathname; } catch { return false; }
  return path === "/api/account/google/start" || path === "/api/account/google/callback";
}

async function start(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const config = googleConfig({
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
  });
  if (!config) return redirect(publicUrl(request, "/login?google=unavailable").toString());

  const gate = await rateLimit("google-start:" + requesterKey(request.headers), { limit: 20, windowSeconds: 15 * 60 });
  if (!gate.ok) {
    return Response.json({ error: tooManyMessage(gate.retryAfter) }, { status: 429, headers: { "Retry-After": String(gate.retryAfter) } });
  }

  const wanted = url.searchParams.get("next") ?? "";
  const next = wanted.startsWith("/") && !wanted.startsWith("//") ? wanted : "/account";
  const origin = siteOrigin()?.origin ?? url.origin;
  const redirectUri = callbackUrl(origin);

  const state = randomBytes(16).toString("base64url");
  const nonce = randomBytes(16).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");

  return redirect(authorizeUrl({ clientId: config.clientId, redirectUri, state, codeChallenge: challenge, nonce }), [
    pendingCookie(JSON.stringify({ state, nonce, verifier, next, redirectUri })),
  ]);
}

async function callback(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const config = googleConfig({
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
  });
  if (!config) return back(request, "unavailable");
  if (!hasAccountStorage()) return back(request, "storage");

  const gate = await rateLimit("google-callback:" + requesterKey(request.headers), { limit: 20, windowSeconds: 15 * 60 });
  if (!gate.ok) {
    return Response.json({ error: tooManyMessage(gate.retryAfter) }, { status: 429, headers: { "Retry-After": String(gate.retryAfter) } });
  }

  if (url.searchParams.get("error")) return back(request, "cancelled");

  let pending: Pending | null = null;
  try {
    const raw = cookieValue(request.headers.get("cookie"), PENDING_COOKIE);
    pending = raw ? (JSON.parse(decodeURIComponent(raw)) as Pending) : null;
  } catch {
    pending = null;
  }
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!pending || !code || !state || state !== pending.state) return back(request, "state");

  let idToken: string | undefined;
  try {
    const exchanged = await fetch(TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      cache: "no-store",
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: pending.redirectUri,
        grant_type: "authorization_code",
        code_verifier: pending.verifier,
      }),
    });
    if (!exchanged.ok) return back(request, "exchange");
    idToken = ((await exchanged.json()) as { id_token?: string }).id_token;
  } catch {
    return back(request, "exchange");
  }
  if (!idToken) return back(request, "exchange");

  const who = identityFrom(claimsFromIdToken(idToken), { clientId: config.clientId, nonce: pending.nonce, now: Date.now() });
  if (!who.ok) {
    const refused = publicUrl(request, "/login");
    refused.searchParams.set("googleSays", who.reason);
    return redirect(refused.toString(), [clearPendingCookie()]);
  }

  const { signInWithGoogle } = await import("@/lib/account-store");
  const signedIn = await signInWithGoogle(who.identity);
  if (!signedIn.ok) {
    const failed = publicUrl(request, "/login");
    failed.searchParams.set("googleSays", signedIn.error);
    return redirect(failed.toString(), [clearPendingCookie()]);
  }

  const { hasSiteAccess } = await import("@/lib/admin-roles");
  const { recordSignIn, whereFrom } = await import("@/lib/signin-log");
  await recordSignIn({
    at: new Date().toISOString(),
    how: (await hasSiteAccess(signedIn.email)) ? "invited" : "google",
    email: signedIn.email,
    ...whereFrom(request.headers),
  });

  const session = accountCookieName() + "=" + (await createRevocableSessionCookie(signedIn.email)) + "; Path=/; Max-Age=" + String(60 * 60 * 24 * 30) + "; HttpOnly; SameSite=lax" + (process.env.NODE_ENV === "production" ? "; Secure" : "");
  return redirect(publicUrl(request, pending.next).toString(), [clearPendingCookie(), session]);
}

export async function serveLightGoogle(request: Request): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  if (path === "/api/account/google/start") return start(request);
  if (path === "/api/account/google/callback") return callback(request);
  return null;
}
