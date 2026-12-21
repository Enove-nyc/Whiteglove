/**
 * A copy of the pages that are the same for every visitor who is not signed
 * in, kept at Cloudflare's edge in front of the app.
 *
 * WHY (AGENTS.md: the free Workers plan allows 10 ms of CPU a request, and a
 * burst of visitors took pages down with error 1102). The home page, Book,
 * About, Contact, the assistant and the guest planner are rebuilt for every
 * visitor although nobody signed out sees anything different. Served from
 * this copy they cost almost nothing — not even the middleware runs — so a
 * burst no longer reaches the app at all.
 *
 * FRESH, THEN STALE, THEN THE APP. A miss that blows the 10 ms cap returns
 * 1102 and stores nothing, so the next visitor used to retry the same
 * expensive render. The copy is now kept for up to 24 hours (our own stored-at
 * stamp, not "now"). A request within five minutes is served as fresh. A
 * request older than five minutes and younger than 24 hours is served
 * immediately, and the app is asked for a new copy on a separate Worker
 * invocation (WORKER_SELF_REFERENCE) that has its own CPU budget. Only when
 * there is no usable copy does the visitor wait on the app.
 *
 * WHAT IS NEVER SERVED FROM IT, and each rule is a reason:
 *   - anybody carrying one of the site's own cookies (white_glove_*): signed
 *     in, admin, a Google sign-in half-way, or the site-access pass the
 *     password gate hands out. A copy made for them could carry their name or
 *     let somebody else past the gate, so they always go to the app.
 *   - any address with a query string: those are prefilled searches and
 *     one-off links (?preview=…, /assistant?ask=…, /contact?reason=…), and
 *     differ per visitor.
 *   - a refresh fetch (x-edge-cache-refresh): the background revalidation
 *     must reach the app, not this copy, or it would never update.
 *   - anything but GET for text/html: the home page also answers in Markdown
 *     to a client that asks for it.
 *   - any host but the public www address: never the admin, the closed kosher
 *     domain or workers.dev.
 * And only a plain 200 HTML answer with no Set-Cookie is ever stored, so a
 * redirect (the password gate, a signed-in redirect) is never copied.
 *
 * /contact and /assistant are included only because their HTML is the same
 * for every signed-out visitor on this host: ContactForm carries no per-visitor
 * token, and /assistant?ask= is already kept out by the query-string rule.
 * /app, /login and a signed-in itinerary are not cached.
 *
 * A NEW DEPLOY NEVER SERVES AN OLD PAGE. The key carries the deployed version,
 * so the moment a release goes live every copy belongs to the old one and is
 * simply not found — an old page would point at script files the new release
 * no longer has. An edit in the admin shows within five minutes plus one
 * background refresh.
 */

export const EDGE_CACHE_HOST = "www.whitegloveitineraries.com";
/** Serve as fresh, and start a background refresh after this many seconds. */
export const EDGE_CACHE_SECONDS = 300;
/** Keep and serve a stale copy for this many seconds (24 hours). */
export const EDGE_CACHE_STALE_SECONDS = 86_400;
export const EDGE_CACHE_STORED_AT_HEADER = "x-edge-cache-stored-at";
export const EDGE_CACHE_REFRESH_HEADER = "x-edge-cache-refresh";

export const EDGE_CACHED_PATHS = new Set([
  "/",
  "/about",
  "/itinerary",
  "/privacy",
  "/terms",
  "/transfers",
  "/esim",
  "/travel-insurance",
  "/assistant",
  "/contact",
]);
/** Pages under these prefixes are cached too (the public sample itineraries). */
export const EDGE_CACHED_PREFIXES = ["/sample-itineraries", "/find"];

type RequestLike = { method: string; url: string; headers: { get(name: string): string | null } };

function pathIsCached(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return (
    EDGE_CACHED_PATHS.has(path) ||
    EDGE_CACHED_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`)) ||
    /^\/i\/[A-Za-z0-9_-]+\/print$/.test(path)
  );
}

export type EdgeCacheBypassReason =
  | "method"
  | "refresh"
  | "bad-url"
  | "query"
  | "path"
  | "cookie"
  | "accept"
  | "no-version"
  | "host-not-public";

/** What the cache decided for one request, and why. `reason` is a fixed word, never request data. */
export type EdgeCacheDecision =
  | { key: string; reason: "eligible"; eligible: true }
  | { key: null; reason: EdgeCacheBypassReason; /** true when only the host (a preview or admin host) kept it out */ eligible: boolean };

/**
 * Decide whether this request may be served from, or stored in, the edge copy.
 *
 * The host is checked last on purpose. A *.workers.dev preview never uses the
 * copy (the Cache API needs a real zone, and a preview's WORKER_SELF_REFERENCE
 * points at production, so a refresh there would store the wrong build), but
 * `eligible: true` with reason `host-not-public` tells a tester that every
 * other rule passed, so on the real www host this request would be cached.
 */
export function edgeCacheDecision(request: RequestLike, version: string): EdgeCacheDecision {
  const no = (reason: EdgeCacheBypassReason): EdgeCacheDecision => ({ key: null, reason, eligible: false });
  if (request.method !== "GET") return no("method");
  if (request.headers.get(EDGE_CACHE_REFRESH_HEADER)) return no("refresh");
  let url: URL;
  try { url = new URL(request.url); } catch { return no("bad-url"); }
  if (url.search) return no("query");
  if (!pathIsCached(url.pathname)) return no("path");
  if (/(^|;\s*)white_glove_/.test(request.headers.get("cookie") ?? "")) return no("cookie");
  const accept = request.headers.get("accept") ?? "";
  if (!accept.includes("text/html")) return no("accept");
  if (!version) return no("no-version");
  if (url.hostname !== EDGE_CACHE_HOST) return { key: null, reason: "host-not-public", eligible: true };
  // Pages choose phone or desktop advertising by the browser's own word.
  const device = /Mobi|Android/i.test(request.headers.get("user-agent") ?? "") ? "m" : "d";
  return { key: `https://${EDGE_CACHE_HOST}${url.pathname}?__edge=${encodeURIComponent(version)}&__d=${device}`, reason: "eligible", eligible: true };
}

/** The cache key for this request, or null when it must go to the app. */
export function edgeCacheKey(request: RequestLike, version: string): string | null {
  return edgeCacheDecision(request, version).key;
}

/**
 * Debug headers added to a page answer so a tester can see what the cache did
 * without logs. Values are fixed words; nothing from the request is echoed.
 *   x-edge-cache:        hit | stale | miss | bypass
 *   x-edge-cache-reason: fresh | stale | stored | expired | cache-error | no-cache-api
 *                        | response-not-cacheable | <a bypass reason above>
 *   x-edge-cache-eligible (bypass only): yes | no — would the real www host cache this request?
 */
export function edgeCacheDebugHeaders(
  status: "hit" | "stale" | "miss" | "bypass",
  reason: string,
  eligible?: boolean,
): Record<string, string> {
  const headers: Record<string, string> = { "x-edge-cache": status, "x-edge-cache-reason": reason };
  if (status === "bypass" && eligible !== undefined) headers["x-edge-cache-eligible"] = eligible ? "yes" : "no";
  return headers;
}

/** The debug headers go on page answers only, never on API, static or socket answers. */
export function wantsEdgeDebugHeaders(request: RequestLike, response: { status: number }): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  if (response.status === 101) return false;
  let path: string;
  try { path = new URL(request.url).pathname; } catch { return false; }
  return !(path.startsWith("/api/") || path.startsWith("/_next/"));
}

/**
 * A page answer to somebody signed in (a site cookie or Authorization header)
 * or one that sets a cookie must never be stored by a shared cache. Next
 * already sends "private, no-store" for these; this makes it a guarantee for
 * any HTML answer that arrives without private or no-store.
 */
export function mustForcePrivate(
  request: { headers: { get(name: string): string | null } },
  response: { headers: { get(name: string): string | null } },
): boolean {
  const personal =
    /(^|;\s*)white_glove_/.test(request.headers.get("cookie") ?? "") ||
    !!request.headers.get("authorization") ||
    !!response.headers.get("set-cookie");
  if (!personal) return false;
  if (!(response.headers.get("content-type") ?? "").includes("text/html")) return false;
  return !/(^|,\s*)(private|no-store)\b/i.test(response.headers.get("cache-control") ?? "");
}

type ResponseLike = { status: number; headers: { get(name: string): string | null } };

/**
 * Whether the app's answer may be kept and handed to the next visitor.
 *
 * Next marks every page it builds per request "private, no-store", so that
 * header cannot be the test here: what keeps a personal page out of this
 * cache is the cookie rule in edgeCacheKey, which sends anybody who could
 * receive one straight to the app.
 */
export function edgeCacheable(response: ResponseLike): boolean {
  return (
    response.status === 200 &&
    !response.headers.get("set-cookie") &&
    (response.headers.get("content-type") ?? "").includes("text/html")
  );
}

export type EdgeCacheFreshness = "fresh" | "stale" | "expired";

/** How a stored copy should be used at `nowMs`, based on its stored-at stamp. */
export function edgeCacheFreshness(storedAtMs: number, nowMs: number): EdgeCacheFreshness {
  const ageSeconds = (nowMs - storedAtMs) / 1000;
  if (ageSeconds < EDGE_CACHE_SECONDS) return "fresh";
  if (ageSeconds < EDGE_CACHE_STALE_SECONDS) return "stale";
  return "expired";
}

export function parseEdgeCacheStoredAt(headers: { get(name: string): string | null }): number | null {
  const raw = headers.get(EDGE_CACHE_STORED_AT_HEADER);
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** A copy we can keep in the Cache API for up to 24 hours. */
export function storedEdgeResponse(response: Response, storedAtMs: number): Response {
  const copy = new Response(response.clone().body, response);
  copy.headers.set("cache-control", `public, max-age=${EDGE_CACHE_STALE_SECONDS}`);
  copy.headers.set(EDGE_CACHE_STORED_AT_HEADER, String(storedAtMs));
  return copy;
}

/** Visitor-facing headers for a copy served from the edge. The browser keeps nothing. */
export function visitorEdgeHeaders(freshness: Exclude<EdgeCacheFreshness, "expired">): { cacheStatus: "hit" | "stale"; cacheControl: "private, no-cache" } {
  return {
    cacheStatus: freshness === "fresh" ? "hit" : "stale",
    cacheControl: "private, no-cache",
  };
}
