import { readJson, shareKey, travelerShareKey } from "@/lib/account-core";
import { disabledResponse, gate, guarded, identityError, identityJson } from "@/lib/native-identity-http";
import { requesterKey } from "@/lib/rate-limit";
import { SHARE_SHAPE } from "@/lib/trip-identity-web";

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
 */

type EdgeCache = {
  match(request: Request | string): Promise<Response | undefined>;
  put(request: Request | string, response: Response): Promise<void>;
};

const WHO_HIT_TTL_S = 60;
const WHO_MISS_TTL_S = 30;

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

export async function serveLightWho(
  request: Request,
  waitUntil?: (promise: Promise<unknown>) => void,
): Promise<Response> {
  const off = disabledResponse();
  if (off) return off;
  const share = new URL(request.url).searchParams.get("share") ?? "";
  if (!SHARE_SHAPE.test(share)) return identityError(400, "bad-request", "Open your trip link again.");

  const cache = edgeCache();
  const key = cacheKeyFor(share);
  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit) {
        const headers = new Headers(hit.headers);
        headers.set("cache-control", "no-store");
        return new Response(hit.body, { status: hit.status, headers });
      }
    } catch {
      /* treat cache errors as a miss */
    }
  }

  return guarded(async () => {

    const limited = await gate([{ key: "ti-who-ip:" + requesterKey(request.headers), limit: 60, windowSeconds: 15 * 60 }]);
    if (limited) return limited;

    // Fast 404 check: if neither the trip share key nor a traveler door key
    // exists in Redis, answer 404 without loading lib/traveler-identity.ts.
    const [tripShare, doorShare] = await Promise.all([
      readJson<unknown>(shareKey(share)),
      readJson<unknown>(travelerShareKey(share)),
    ]);
    if (!tripShare && !doorShare) {
      const { rememberWhoMiss } = await import("./who-miss-memory");
      rememberWhoMiss(share);
      const notFound = identityError(404, "code-not-recognized", "This trip link is not active.");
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
      ? identityJson(who)
      : identityError(404, "code-not-recognized", "This trip link is not active.");
    if (cache) {
      const ttl = who ? WHO_HIT_TTL_S : WHO_MISS_TTL_S;
      const write = cache.put(key, cacheableCopy(answer, ttl)).catch(() => undefined);
      if (waitUntil) waitUntil(write);
      else await write;
    }
    return answer;
  });
}
