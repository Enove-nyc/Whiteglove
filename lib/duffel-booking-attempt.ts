/**
 * Reserve one offer before contacting the supplier. A failed or ambiguous
 * supplier response must never cause a second purchase to be sent.
 *
 * Upstash is the store whenever it is configured. A preview with no Redis
 * may use a per-isolate memory store only when the host is not a production
 * host and the Duffel token in use is a test token. Every other case stays
 * unavailable, which the booking routes answer with 503.
 */

import { DUFFEL_PRODUCTION_HOSTS, requestHostname } from "@/lib/duffel-token";

export type DuffelClaimResult = "claimed" | "duplicate" | "unavailable";

type HeadersLike = { get(name: string): string | null };

export type DuffelClaimContext = {
  headers?: HeadersLike;
  tokenKind?: "test" | "live";
};

const ATTEMPT_PREFIX = "white-glove:duffel:attempt:";
const ATTEMPT_TTL_SECONDS = 7 * 86400;

const memoryClaims = new Map<string, number>();

export function clearTemporaryDuffelClaims() {
  memoryClaims.clear();
}

function redisConfigured() {
  return Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}

/** True only for a named non-production host using a Duffel test token. */
export function temporaryDuffelClaimAllowed(context?: DuffelClaimContext): boolean {
  if (!context?.headers || context.tokenKind !== "test") return false;
  const host = requestHostname(context.headers);
  if (!host) return false;
  return !(DUFFEL_PRODUCTION_HOSTS as readonly string[]).includes(host);
}

function claimInMemory(offerId: string): DuffelClaimResult {
  const key = ATTEMPT_PREFIX + offerId;
  const now = Date.now();
  const expires = memoryClaims.get(key);
  if (expires !== undefined && expires > now) return "duplicate";
  memoryClaims.set(key, now + ATTEMPT_TTL_SECONDS * 1000);
  return "claimed";
}

async function claimInRedis(offerId: string): Promise<DuffelClaimResult> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return "unavailable";
  try {
    const response = await fetch(url.replace(/\/$/, ""), {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(["SET", ATTEMPT_PREFIX + offerId, "submitted", "NX", "EX", ATTEMPT_TTL_SECONDS]),
      cache: "no-store", signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return "unavailable";
    const result = await response.json();
    return result.result === "OK" ? "claimed" : result.result === null ? "duplicate" : "unavailable";
  } catch { return "unavailable"; }
}

export async function claimFlightBooking(offerId: string, context?: DuffelClaimContext): Promise<DuffelClaimResult> {
  if (redisConfigured()) return claimInRedis(offerId);
  if (temporaryDuffelClaimAllowed(context)) return claimInMemory(offerId);
  return "unavailable";
}
