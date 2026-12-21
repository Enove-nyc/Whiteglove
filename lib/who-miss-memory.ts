/**
 * Remembers, inside this isolate, which share ids GET /api/trip-identity/who
 * answered 404 for. A repeat 404 is answered from here before
 * lib/light-who-api.ts (and the identity helpers it imports) is loaded and
 * before any store read.
 *
 * Only 404s for shares that matched neither share key are remembered, for
 * 30 s, the same time the edge copy of a who 404 is kept. A share created
 * inside that window can be answered 404 by the same isolate for at most
 * 30 s, as the edge copy already allows.
 */
const MISS_TTL_MS = 30_000;
const MAX_ENTRIES = 500;
const misses = new Map<string, number>();

export const WHO_NOT_FOUND_BODY = JSON.stringify({ error: "code-not-recognized", message: "This trip link is not active." });

export function rememberWhoMiss(share: string, now = Date.now()): void {
  if (misses.size >= MAX_ENTRIES) {
    for (const [key, until] of misses) {
      if (until <= now) misses.delete(key);
    }
    if (misses.size >= MAX_ENTRIES) {
      const oldest = misses.keys().next().value;
      if (oldest !== undefined) misses.delete(oldest);
    }
  }
  misses.delete(share);
  misses.set(share, now + MISS_TTL_MS);
}

export function isRememberedWhoMiss(share: string, now = Date.now()): boolean {
  const until = misses.get(share);
  if (until === undefined) return false;
  if (until <= now) {
    misses.delete(share);
    return false;
  }
  return true;
}

export function clearWhoMisses(): void {
  misses.clear();
}

/** The 404 the who route sends for a share that is not active. */
export function whoNotFoundResponse(): Response {
  return new Response(WHO_NOT_FOUND_BODY, {
    status: 404,
    headers: {
      "content-type": "application/json",
      "cache-control": "private, no-cache, no-store, max-age=0, must-revalidate",
      vary: "rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch,Authorization, Cookie",
    },
  });
}
