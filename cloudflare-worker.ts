/**
 * The site's Cloudflare Worker: OpenNext's built worker for every request, plus
 * a timer (owner, 18 November 2026).
 *
 * THE TIMER. On Railway an in-process scheduler (lib/cron-scheduler.ts) checked
 * followed flights every 30 minutes. A Worker has no process to keep a timer
 * in, so Cloudflare's own cron trigger (wrangler.jsonc, "triggers") calls the
 * existing /api/cron/flight-status route instead — through the Worker's own
 * service binding, behind the same CRON_SECRET as ever. Trip reminders are not
 * here: the daily GitHub workflow (.github/workflows/daily-notifications.yml)
 * already sends them, with a failure alert.
 */

// Built by `opennextjs-cloudflare build` before Wrangler bundles this file.
import openNextWorker from "./.open-next/worker.js";
import { EDGE_CACHE_REFRESH_HEADER, edgeCacheDebugHeaders, edgeCacheDecision, edgeCacheFreshness, edgeCacheable, mustForcePrivate, parseEdgeCacheStoredAt, storedEdgeResponse, visitorEdgeHeaders, wantsEdgeDebugHeaders } from "./lib/edge-page-cache";
import { keepNothingInSharedCaches } from "./lib/static-variants";
import { garamondLogoResponse } from "./lib/garamond-logo";
export { AccountPasswordDerivation } from "./lib/account-password-derivation";

type Env = {
  CRON_SECRET?: string;
  /** Which deploy is running; keys the page cache so a release never serves an old page. */
  CF_VERSION_METADATA?: { id?: string };
  WORKER_SELF_REFERENCE: { fetch(input: string, init?: RequestInit): Promise<Response> };
};

type ScheduledContext = { waitUntil(promise: Promise<unknown>): void };
type EdgeCache = { match(key: string): Promise<Response | undefined>; put(key: string, response: Response): Promise<void> };

/** The app's answer; a prerendered public page goes out as private, as it did before (lib/static-variants.ts). */
async function appFetch(request: Request, env: Env, ctx: ScheduledContext): Promise<Response> {
  return keepNothingInSharedCaches(request, await openNextWorker.fetch(request, env, ctx));
}

/**
 * Ask the app for a new copy on a separate invocation, so the visitor who
 * received the stale page does not share that render's 10 ms CPU budget.
 * A failed refresh leaves the stale copy in place.
 */
async function refreshEdgeCache(
  env: Env,
  cache: EdgeCache,
  key: string,
  request: Request,
): Promise<void> {
  const headers = new Headers(request.headers);
  headers.set(EDGE_CACHE_REFRESH_HEADER, "1");
  try {
    const response = await env.WORKER_SELF_REFERENCE.fetch(request.url, { method: "GET", headers });
    if (edgeCacheable(response)) {
      await cache.put(key, storedEdgeResponse(response, Date.now()));
    }
  } catch {
    /* keep the stale copy */
  }
}

/**
 * Add the cache debug headers to a page answer, and make sure a signed-in or
 * cookie-setting page is marked private. Copies the response only when a
 * header actually has to change.
 */
function annotate(request: Request, response: Response, debug: Record<string, string>): Response {
  const debugOn = wantsEdgeDebugHeaders(request, response);
  const forcePrivate = mustForcePrivate(request, response);
  if (!debugOn && !forcePrivate) return response;
  const out = new Response(response.body, response);
  if (debugOn) for (const [name, value] of Object.entries(debug)) out.headers.set(name, value);
  if (forcePrivate) out.headers.set("cache-control", "private, no-store");
  return out;
}

const worker = {
  /**
   * The pages that are the same for every signed-out visitor come from a
   * copy at the edge (lib/edge-page-cache.ts): fresh for five minutes,
   * then stale-while-revalidate for up to 24 hours. Everything else, and
   * anybody signed in, goes to the app exactly as before.
   */
  async fetch(request: Request, env: Env, ctx: ScheduledContext): Promise<Response> {
    // Logo round 3 option 1 (Garamond W): /favicon.ico answers with the new icon. The build
    // removes the old app/favicon.ico copy from the assets, so this request reaches the Worker.
    if (new URL(request.url).pathname === "/favicon.ico") {
      const icon = garamondLogoResponse(request);
      if (icon) return icon;
    }
    const decision = edgeCacheDecision(request, env.CF_VERSION_METADATA?.id ?? "");
    const key = decision.key;
    const cache = key ? (globalThis as unknown as { caches?: { default?: EdgeCache } }).caches?.default : undefined;
    if (!key || !cache) {
      const response: Response = await appFetch(request, env, ctx);
      const reason = key ? "no-cache-api" : decision.reason;
      return annotate(request, response, edgeCacheDebugHeaders("bypass", reason, decision.eligible));
    }
    let missReason = "stored";
    try {
      const hit = await cache.match(key);
      if (hit) {
        const storedAt = parseEdgeCacheStoredAt(hit.headers);
        const freshness = storedAt == null ? "expired" : edgeCacheFreshness(storedAt, Date.now());
        if (freshness === "fresh" || freshness === "stale") {
          if (freshness === "stale") {
            ctx.waitUntil(refreshEdgeCache(env, cache, key, request));
          }
          const served = new Response(hit.body, hit);
          const headers = visitorEdgeHeaders(freshness);
          for (const [name, value] of Object.entries(edgeCacheDebugHeaders(headers.cacheStatus, freshness))) served.headers.set(name, value);
          // The browser keeps nothing: somebody who signs in a minute later must
          // get their own page from the app, not this copy from their own cache.
          served.headers.set("cache-control", headers.cacheControl);
          return served;
        }
        missReason = "expired";
      }
    } catch {
      /* a cache that cannot be read is simply a miss */
      missReason = "cache-error";
    }
    const response: Response = await appFetch(request, env, ctx);
    if (edgeCacheable(response)) {
      ctx.waitUntil(cache.put(key, storedEdgeResponse(response, Date.now())).catch(() => undefined));
      return annotate(request, response, edgeCacheDebugHeaders("miss", missReason));
    }
    return annotate(request, response, edgeCacheDebugHeaders("bypass", "response-not-cacheable", true));
  },

  async scheduled(_controller: unknown, env: Env, ctx: ScheduledContext): Promise<void> {
    if (!env.CRON_SECRET) {
      console.error("[cron] flight-status timer fired but CRON_SECRET is not set.");
      return;
    }
    ctx.waitUntil(
      env.WORKER_SELF_REFERENCE.fetch("https://www.whitegloveitineraries.com/api/cron/flight-status", {
        headers: { authorization: `Bearer ${env.CRON_SECRET}` },
      }).then(async (response) => {
        if (!response.ok) console.error(`[cron] flight-status answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
      }),
    );
  },
};

export default worker;
