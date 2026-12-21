"use client";

/**
 * Shared client-side fetch for GET /api/account/me.
 *
 * Navbar, IdleLogout, useSavedPlaces and useViewer all mount on the same page.
 * Sharing one in-flight request (and keeping the parsed answer for a couple of
 * seconds) turns three parallel /api/account/me calls on every page load into
 * one, without caching across sign-in or sign-out (clearAccountMeCache resets).
 */

export type AccountMeResponse = {
  signedIn?: boolean;
  sessionEmail?: string | null;
  account?: {
    email?: string;
    name?: string;
    phone?: string;
    routeCount?: number;
    favoriteCount?: number;
    createdAt?: string;
    verifiedAt?: string;
    avatarMediaId?: string;
  } | null;
  data?: {
    favorites?: unknown[];
    route?: unknown[];
    [key: string]: unknown;
  } | null;
  plan?: string;
  paid?: boolean;
};

const TTL_MS = 3_000;
let inFlight: Promise<AccountMeResponse | null> | null = null;
let cachedValue: AccountMeResponse | null = null;
let cachedAt = 0;

export function fetchAccountMe(): Promise<AccountMeResponse | null> {
  if (cachedValue !== null && Date.now() - cachedAt < TTL_MS) {
    return Promise.resolve(cachedValue);
  }
  if (inFlight) return inFlight;
  inFlight = fetch("/api/account/me", { cache: "no-store" })
    .then((r) => (r.ok ? (r.json() as Promise<AccountMeResponse>) : null))
    .then((data) => {
      cachedValue = data;
      cachedAt = Date.now();
      return data;
    })
    .catch(() => null)
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

export function clearAccountMeCache() {
  inFlight = null;
  cachedValue = null;
  cachedAt = 0;
}
