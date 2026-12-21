import { readJson, shareKey, travelerShareKey } from "@/lib/account-core";
import { rateLimit, requesterKey, tooManyMessage } from "@/lib/rate-limit";
import { rememberWhoMiss, whoNotFoundResponse } from "./who-miss-memory";

/**
 * Fast, cached GET /api/trip-identity/who?share=...
 *
 * WHY (MAN-9): on production, /api/trip-identity/who had a 244 ms median CPU
 * and 186-358 ms even on 404s. Here:
 *   1. Invalid share shapes return 400 immediately without touching Redis or
 *      loading lib/traveler-identity.ts.
 *   2. Warm 200 and 404 answers come straight from Cloudflare's edge cache
 *      (caches.default, 60 s for 200, 30 s for 404) at ~0-1 ms CPU.
 *   3. On a cold cache miss, we check the share keys in Redis first; if
 *      neither exists, we return and cache 404 without ever importing
 *      lib/traveler-identity.ts.
 *
 * This module does not import next/server or lib/traveler-identity.ts.
 * A fresh unknown share used to load both (via lib/native-identity-http.ts
 * and lib/trip-identity-web.ts) and sometimes cost 200-600 ms of CPU.
 * Answers use the same status, body and Cache-Control / Vary as before.
 */

type EdgeCache = {
  match(request: Request | string): Promise<Response | undefined>;
  put(request: Request | string, response: Response): Promise<void>;
};

const WHO_HIT_TTL_S = 60;
const WHO_MISS_TTL_S = 30;
const SHARE_SHAPE = /^[A-Za-z0-9_-]{6,128}$/;

const NO_STORE = {
  "content-type": "application/json",
  "cache-control": "private, no-store",
  vary: "Authorization, Cookie",
};

function edgeCache(): EdgeCache | undefined {
  return (globalThis as unknown as { caches?: { default?: EdgeCache } }).caches?.default;
}

function cacheKeyFor(share: string): string {
  return "https://who-cache.internal/v1/" + encodeURIComponent(share);
}

function cacheableCopy(response: Response, ttlSeconds: number): Response {
  const headers = new Headers(response.headers);
  headers.set("cache-control", "public, max-age=" + ttlSeconds);
  return new Response(response.clone().body, { status: response.status, headers });
}

function whoJson(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...NO_STORE, ...extra } });
}

function whoError(status: number, error: string, message: string, extra: Record<string, string> = {}): Response {
  return whoJson({ error, message }, status, extra);
}

async function gateWho(request: Request): Promise<Response | null> {
  const result = await rateLimit("ti-who-ip:" + requesterKey(request.headers), { limit: 60, windowSeconds: 15 * 60 });
  if (result.ok) return null;
  return whoError(429, "rate-limited", tooManyMessage(result.retryAfter), { "retry-after": String(result.retryAfter) });
}

export async function serveLightWho(
  request: Request,
  waitUntil?: (promise: Promise<unknown>) => void,
): Promise<Response> {
  if (process.env.WGI_TRAVELER_CODES !== "1") return whoError(404, "disabled", "Not available.");
  const share = new URL(request.url).searchParams.get("share") ?? "";
  if (!SHARE_SHAPE.test(share)) return whoError(400, "bad-request", "Open your trip link again.");

  const cache = edgeCache();
  const key = cacheKeyFor(share);
  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit) {
        const headers = new Headers(hit.headers);
        // Same headers as the first answer (P582-01): private, no-store and Vary.
        headers.set("cache-control", "private, no-store");
        headers.set("vary", "Authorization, Cookie");
        return new Response(hit.body, { status: hit.status, headers });
      }
    } catch {
      /* treat cache errors as a miss */
    }
  }

  try {
    const limited = await gateWho(request);
    if (limited) return limited;

    // Fast 404 check: if neither the trip share key nor a traveler door key
    // exists in Redis, answer 404 without loading lib/traveler-identity.ts.
    const [tripShare, doorShare] = await Promise.all([
      readJson<unknown>(shareKey(share)),
      readJson<unknown>(travelerShareKey(share)),
    ]);
    if (!tripShare && !doorShare) {
      rememberWhoMiss(share);
      const notFound = whoNotFoundResponse();
      if (cache) {
        const write = cache.put(key, cacheableCopy(notFound, WHO_MISS_TTL_S)).catch(() => undefined);
        if (waitUntil) waitUntil(write);
        else await write;
      }
      return notFound;
    }

    const { whoIsOnTrip } = await import("@/lib/traveler-identity");
    const who = await whoIsOnTrip(share);
    const answer = who
      ? whoJson(who)
      : whoNotFoundResponse();
    if (!who) rememberWhoMiss(share);
    if (cache) {
      const ttl = who ? WHO_HIT_TTL_S : WHO_MISS_TTL_S;
      const write = cache.put(key, cacheableCopy(answer, ttl)).catch(() => undefined);
      if (waitUntil) waitUntil(write);
      else await write;
    }
    return answer;
  } catch (error) {
    if (!(error instanceof Error) || error.name !== "IdentityStoreError") console.error("[identity]", error);
    return whoError(503, "unavailable", "Please try again in a moment.");
  }
}
