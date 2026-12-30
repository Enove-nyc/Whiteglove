// @ts-nocheck -- imports the built .open-next/worker.js, which exists only after the OpenNext build; this file stays outside tsconfig except when cloudflare-entry.ts imports it.
import { withTripVary } from "./lib/trip-app-cache";
import { guardAccountCookie, responseSetsAccountCookie, upgradedAccountCookie } from "./lib/account-session-revocation";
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

import { EDGE_CACHE_REFRESH_HEADER, edgeCacheDebugHeaders, edgeCacheDecision, edgeCacheFreshness, edgeCacheable, mustForcePrivate, parseEdgeCacheStoredAt, storedEdgeResponse, visitorEdgeHeaders, wantsEdgeDebugHeaders } from "./lib/edge-page-cache";
import { keepNothingInSharedCaches } from "./lib/static-variants";
import { servePrerendered, type PrerenderedEnv } from "./lib/prerendered-front";
import { handleSignedOutPageCache } from "./lib/signed-out-page-cache";
import { withDocumentLangResponse } from "./lib/document-lang";
import { handleTripAppCache } from "./lib/trip-app-cache";
import { isLightApiRequest, serveLightApi } from "./lib/light-api";
import { QUICK_ADD_PATHS, serveQuickAdd } from "./lib/quick-add-routes";
import { isLightTripRequest, serveLightTripApi } from "./lib/light-trip-api";
import { rejectAdminScanner } from "./lib/admin-scanner-guard";
import { serveAssetLinks } from "./lib/assetlinks";
export { QuickAddLimits } from "./lib/quick-add-limits";
export { AccountPasswordDerivation } from "./lib/account-password-derivation";

type OpenNextWorker = { fetch(request: Request, env: unknown, ctx: ScheduledContext): Promise<Response> };

/**
 * NEXT IS LOADED ONLY WHEN A REQUEST NEEDS IT (free plan, 10 ms of CPU).
 *
 * The OpenNext worker (built by `opennextjs-cloudflare build` before Wrangler
 * bundles this file) brings the middleware and, on its first request, the
 * whole Next server: 200-300 ms of CPU on a fresh isolate. A static import
 * evaluated the middleware for every request, including the ones this file
 * answers itself. Imported here on first use instead, it is never started for
 * a prerendered page (lib/prerendered-front.ts), a light API route
 * (lib/light-api.ts) or an edge-cache hit, and is shared by every request after
 * the first that needs it.
 */
let openNextModule: Promise<OpenNextWorker> | null = null;
function loadOpenNext(): Promise<OpenNextWorker> {
  // Tests set this so a route that falls through to Next does not import the
  // built OpenNext worker. Node cannot load that bundle (middleware handler.mjs).
  const stub = (globalThis as { __WG_TEST_NEXT__?: OpenNextWorker }).__WG_TEST_NEXT__;
  if (stub) return Promise.resolve(stub);
  // Built by `opennextjs-cloudflare build` before Wrangler bundles this file.
  openNextModule ??= import("./.open-next/worker.js").then((module) => module.default as OpenNextWorker);
  return openNextModule;
}

/**
 * Vars and secrets as process.env, before anything reads them. OpenNext does
 * the same when it starts (and the Worker's nodejs_compat already fills it in
 * at this compatibility date); doing it here too means the light routes and the
 * prerendered pages, which run before OpenNext, read the same settings
 * (WGI_TRAVELER_CODES, the site lock's Upstash) whatever the runtime defaults.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { applyWgiConfig } from "./lib/wgi-config";
/**
 * Next caches a fake AsyncLocalStorage if one of its modules loads before
 * OpenNext puts the real one on globalThis. The light cron can load Next
 * modules (next/cache, next/headers through the account store) on a due run
 * before any request started Next, and later requests in that isolate then
 * failed with the intermittent 500 "AsyncLocalStorage accessed in runtime
 * where it is not available". Set the real one before anything loads.
 */
(globalThis as unknown as { AsyncLocalStorage?: unknown }).AsyncLocalStorage ??= AsyncLocalStorage;

let envCopied = false;
function copyEnvToProcess(env: Record<string, unknown>): void {
  if (envCopied) return;
  envCopied = true;
  const target = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  if (!target) return;
  for (const [key, value] of Object.entries(env)) {
    if (typeof value === "string" && target[key] === undefined) target[key] = value;
  }
  applyWgiConfig(env);
}

type Env = PrerenderedEnv & {
  CRON_SECRET?: string;
  /** Which deploy is running; keys the page cache so a release never serves an old page. */
  CF_VERSION_METADATA?: { id?: string };
  WORKER_SELF_REFERENCE: { fetch(input: string, init?: RequestInit): Promise<Response> };
};

type ScheduledContext = { waitUntil(promise: Promise<unknown>): void };
type EdgeCache = { match(key: string): Promise<Response | undefined>; put(key: string, response: Response): Promise<void> };

/** The app's answer; a prerendered public page goes out as private, as it did before (lib/static-variants.ts). */
async function appFetch(request: Request, env: Env, ctx: ScheduledContext): Promise<Response> {
  const openNextWorker = await loadOpenNext();
  const answer = withTripVary(keepNothingInSharedCaches(request, await openNextWorker.fetch(request, env, ctx)), new URL(request.url).pathname);
  // Spanish and Hebrew /privacy and /delete-account rendered by Next: <html lang> follows the page (lib/document-lang.ts).
  return withDocumentLangResponse(request, answer);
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

function request_is_light_cron(request: Request): boolean {
  if (request.method !== "GET") return false;
  try {
    return new URL(request.url).pathname === "/api/cron/flight-status";
  } catch {
    return false;
  }
}

export const worker = {
  /**
   * The pages that are the same for every signed-out visitor come from a
   * copy at the edge (lib/edge-page-cache.ts): fresh for five minutes,
   * then stale-while-revalidate for up to 24 hours. Everything else, and
   * anybody signed in, goes to the app exactly as before.
   */
  async fetch(incoming: Request, env: Env, ctx: ScheduledContext): Promise<Response> {
    copyEnvToProcess(env as unknown as Record<string, unknown>);
    (globalThis as { __wgiWorkerEnv?: unknown }).__wgiWorkerEnv = env;
    (globalThis as { __wgiRequestOrigin?: string }).__wgiRequestOrigin = new URL(incoming.url).origin;
    // Account session check (Tester #567 B1). The quick-add routes, the light
    // API and the trip app cache answer before Next and its middleware, so a
    // revoked account cookie is removed here, once, for every path.
    const guard = await guardAccountCookie(incoming);
    const response = await worker.route(guard.request, env, ctx);
    if (guard.upgradeEmail && !responseSetsAccountCookie(response)) {
      const cookie = await upgradedAccountCookie(guard.upgradeEmail);
      if (cookie) {
        const out = new Response(response.body, response);
        out.headers.append("set-cookie", cookie);
        return out;
      }
    }
    return response;
  },

  async route(request: Request, env: Env, ctx: ScheduledContext): Promise<Response> {
    // Digital Asset Links on the light path: 200 application/json with no redirect.
    const assetLinks = serveAssetLinks(request);
    if (assetLinks) return assetLinks;
    // Reject vulnerability-scanner probes on the admin host before Next loads (MAN-9).
    const scanned = rejectAdminScanner(request);
    if (scanned) return scanned;
    // App 2.1.0 quick add: AI reading and place search, without Next (lib/quick-add-routes.ts).
    if (QUICK_ADD_PATHS.has(new URL(request.url).pathname)) {
      return serveQuickAdd(request, (p) => ctx.waitUntil(p));
    }
    // Sign-in, identity, native trip, claims and health, without Next (lib/front-layer.ts).
    try {
      (globalThis as { __wgiWorkerEnv?: unknown }).__wgiWorkerEnv = env;
      const { serveFrontLayer } = await import("./lib/front-layer");
      const front = await serveFrontLayer(request);
      if (front) {
        const path = new URL(request.url).pathname;
        if ((path === "/api/account/login" || path === "/api/native/v1/identity/login") && front.ok) {
          const setCookie = front.headers.get("set-cookie") ?? "";
          const match = /(?:^|,\s*)(white_glove_account=[^;]+)/.exec(setCookie);
          if (match) {
            const cookie = match[1];
            const origin = new URL(request.url).origin;
            ctx.waitUntil(fetch(origin + "/account", { headers: { cookie, accept: "text/html" } }).then((res) => res.arrayBuffer()).catch(() => undefined));
          }
        }
        return front;
      }
    } catch {
      /* the app answers instead */
    }
    // The busiest small API routes, without Next (lib/light-api.ts).
    if (isLightApiRequest(request)) {
      try {
        const light = await serveLightApi(request.clone());
        if (light) return light;
      } catch {
        /* the app answers instead */
      }
    }
    // The trip app's call, chat and who routes, without Next (lib/light-trip-api.ts).
    if (isLightTripRequest(request)) {
      try {
        const light = await serveLightTripApi(request, (p) => ctx.waitUntil(p));
        if (light) return light;
      } catch {
        /* the app answers instead */
      }
    }
    // Signed-out /itinerary, /follow-flight, /show-card, /book and shared trips,
    // rendered by this deploy and reused only while everything they were
    // rendered from is unchanged (lib/fresh-html.ts).
    try {
      const { serveFreshHtml } = await import("./lib/fresh-html");
      const fresh = await serveFreshHtml(request, ctx, () => appFetch(request, env, ctx), env.CF_VERSION_METADATA?.id ?? "", { assets: env.ASSETS });
      if (fresh) return fresh;
    } catch {
      /* the app answers instead */
    }
    // Signed-in /account, reused from the store while that account is unchanged.
    try {
      const { serveAccountHtml } = await import("./lib/account-html-cache");
      const accountHtml = await serveAccountHtml(request, ctx, () => appFetch(request, env, ctx), env.CF_VERSION_METADATA?.id ?? "", env.ASSETS);
      if (accountHtml) return accountHtml;
    } catch {
      /* the app answers instead */
    }
    // A prerendered public page, straight from the static assets (lib/prerendered-front.ts).
    const prerendered = await servePrerendered(request, env);
    if (prerendered) return prerendered;
    // Signed-out /itinerary, share and print HTML, cached by trip version and locale.
    try {
      const signedOut = await handleSignedOutPageCache(request, ctx, () => appFetch(request, env, ctx));
      if (signedOut) return signedOut;
    } catch {
      /* the app answers instead */
    }
    // Authenticated per-traveler trip app cache (/t/<door>/app, /i/<share>/app), before Next (lib/trip-app-cache.ts).
    const tripCached = await handleTripAppCache(request, env, ctx, () => appFetch(request, env, ctx));
    if (tripCached) return tripCached;
    const htmlVersion = env.CF_VERSION_METADATA?.id ?? "";
    try {
      const { readNextHtmlCache } = await import("./lib/next-html-cache");
      const cachedHtml = await readNextHtmlCache(request, htmlVersion);
      if (cachedHtml) return cachedHtml;
    } catch {
      /* render instead */
    }
    const decision = edgeCacheDecision(request, env.CF_VERSION_METADATA?.id ?? "");
    const key = decision.key;
    const cache = key ? (globalThis as unknown as { caches?: { default?: EdgeCache } }).caches?.default : undefined;
    if (!key || !cache) {
      const response: Response = await appFetch(request, env, ctx);
      try {
        const { storeNextHtmlCache } = await import("./lib/next-html-cache");
        await storeNextHtmlCache(request, response, htmlVersion, (p) => ctx.waitUntil(p));
      } catch {
        /* cache is optional */
      }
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
    try {
      const { storeNextHtmlCache } = await import("./lib/next-html-cache");
      await storeNextHtmlCache(request, response, htmlVersion, (p) => ctx.waitUntil(p));
    } catch {
      /* cache is optional */
    }
    if (edgeCacheable(response)) {
      ctx.waitUntil(cache.put(key, storedEdgeResponse(response, Date.now())).catch(() => undefined));
      return annotate(request, response, edgeCacheDebugHeaders("miss", missReason));
    }
    return annotate(request, response, edgeCacheDebugHeaders("bypass", "response-not-cacheable", true));
  },

  async scheduled(_controller: unknown, env: Env, ctx: ScheduledContext): Promise<void> {
    // Runs in this invocation, without starting Next (lib/light-cron.ts).
    copyEnvToProcess(env as unknown as Record<string, unknown>);
    ctx.waitUntil(
      import("./lib/light-cron").then(async ({ runLightCron }) => {
        const result = await runLightCron();
        console.log("[cron] flight-status", JSON.stringify(result));
      }),
    );
  },
};

export default worker;
export type { Env, ScheduledContext };

// The flight-status cron endpoint, without Next and before the account cookie
// guard (lib/light-cron.ts). It sits here, outside the worker object, so that
// merging production (which rewrote the top of fetch for the account session
// check) does not conflict with it. Same order as before: env copied, then the
// cron path answered, before the guard.
const guardedFetch = worker.fetch;
worker.fetch = async (incoming: Request, env: Env, ctx: ScheduledContext): Promise<Response> => {
  copyEnvToProcess(env as unknown as Record<string, unknown>);
  if (request_is_light_cron(incoming)) {
    const { serveLightCron } = await import("./lib/light-cron");
    return serveLightCron(incoming);
  }
  // Next's image optimizer asks for an IMAGES binding this Worker does not have,
  // and logs "IMAGES binding is not defined". Serve the original file instead.
  const imageUrl = new URL(incoming.url);
  if (imageUrl.pathname === "/_next/image") {
    const source = imageUrl.searchParams.get("url") || "";
    if (source.startsWith("/") && !source.startsWith("//")) {
      return Response.redirect(new URL(source, imageUrl.origin).toString(), 302);
    }
  }
  return guardedFetch(incoming, env, ctx);
};
