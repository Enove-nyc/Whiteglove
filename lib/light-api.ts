/**
 * The site's busiest small API routes, answered by the Worker without starting
 * Next (free plan: 10 ms of CPU a request).
 *
 * WHY. Every page view asks for /api/account/me (several times), posts to
 * /api/analytics, and reads /api/promotions and /api/airports. Each is a few
 * lines over an Upstash read or write, but through Next each one paid for
 * loading the Next server: 200-300 ms of CPU on an isolate's first request,
 * 15-40 ms after that. Here they cost a few ms.
 *
 * SAME ANSWERS. Each handler below is the route's own logic, calling the same
 * library functions as app/api/<route>/route.ts, with the same status codes,
 * bodies and headers (the site headers from lib/response-headers.ts and the
 * router Vary Next adds). Only what is certain is handled here:
 *   - /api/account/me only for a visitor with no account cookie (signed out);
 *     anybody with one goes to the app, which reads their account.
 *   - only the public www host and workers.dev previews. The booking host has
 *     its own gate in the middleware, so it is never answered here.
 * Anything else, or any error before an answer is ready, goes to the app.
 *
 * The libraries are imported only when their route is asked for, so a page
 * request never loads them.
 */

import { hostMayUsePrerendered } from "./prerendered-front";
import { applySiteResponseHeaders, NEXT_ROUTER_VARY } from "./response-headers";

export const LIGHT_API_PATHS = new Set(["/api/account/me", "/api/analytics", "/api/promotions", "/api/airports", "/api/connection"]);

function json(body: unknown, init: { status?: number; headers?: Record<string, string> } = {}): Response {
  const headers = new Headers({ "content-type": "application/json" });
  applySiteResponseHeaders(headers);
  headers.set("vary", NEXT_ROUTER_VARY);
  for (const [key, value] of Object.entries(init.headers ?? {})) headers.set(key, value);
  return new Response(JSON.stringify(body), { status: init.status ?? 200, headers });
}

function empty(status: number): Response {
  const headers = new Headers();
  applySiteResponseHeaders(headers);
  headers.set("vary", NEXT_ROUTER_VARY);
  return new Response(null, { status, headers });
}

/** Does this request belong here at all (path, method, host, cookie)? */
export function isLightApiRequest(request: { method: string; url: string; headers: { get(name: string): string | null } }): boolean {
  let url: URL;
  try { url = new URL(request.url); } catch { return false; }
  if (!LIGHT_API_PATHS.has(url.pathname)) return false;
  if (!hostMayUsePrerendered(request.headers.get("host") ?? url.host)) return false;
  switch (url.pathname) {
    case "/api/account/me":
      return request.method === "GET" && !/(^|;\s*)white_glove_account=/.test(request.headers.get("cookie") ?? "");
    case "/api/connection":
      return request.method === "GET" || request.method === "HEAD";
    case "/api/analytics":
      return request.method === "POST";
    default:
      return request.method === "GET";
  }
}

/**
 * The headers the route sees through Next. OpenNext gives Next the
 * X-Forwarded-For it received, or "::1" when there was none, and the
 * rate limiter keys on it (lib/rate-limit.ts, requesterKey).
 */
function nextLikeHeaders(request: Request): Headers {
  const headers = new Headers(request.headers);
  if (!headers.has("x-forwarded-for")) headers.set("x-forwarded-for", "::1");
  return headers;
}

/** Answer one of the light routes, or null to let the app answer. */
export async function serveLightApi(request: Request): Promise<Response | null> {
  if (!isLightApiRequest(request)) return null;
  const url = new URL(request.url);
  switch (url.pathname) {
    case "/api/account/me":
      // app/api/account/me/route.ts with no session cookie: nobody is signed in.
      return json(
        { signedIn: false, sessionEmail: null, account: null, data: null, plan: (await import("./account-plans")).planOf(null), paid: false },
        { headers: { "Cache-Control": "no-store, max-age=0" } },
      );
    case "/api/promotions":
      return promotions(request, url);
    case "/api/airports":
      return airports();
    case "/api/analytics":
      return analytics(request);
    case "/api/connection":
      if (request.method === "HEAD") {
        const headers = new Headers({ "cache-control": "no-store" });
        applySiteResponseHeaders(headers);
        headers.set("vary", NEXT_ROUTER_VARY);
        return new Response(null, { status: 200, headers });
      }
      return json({ ok: true, now: new Date().toISOString() }, { headers: { "cache-control": "no-store" } });
    default:
      return null;
  }
}

/** app/api/promotions/route.ts */
async function promotions(request: Request, url: URL): Promise<Response> {
  const path = url.searchParams.get("path") || "/";
  const userAgent = request.headers.get("user-agent") || "";
  const device = /Mobi|Android/i.test(userAgent) ? "mobile" : "desktop";
  try {
    const { getPublicPromotionSlots } = await import("./public-promotions");
    return json(await getPublicPromotionSlots(path, device));
  } catch {
    return json({ topBanner: null, popup: null, bottomBanner: null });
  }
}

/** app/api/airports/route.ts */
async function airports(): Promise<Response> {
  const { readAirportEdits } = await import("./airport-store");
  const edits = await readAirportEdits();
  return json(edits, { headers: { "cache-control": "public, max-age=60" } });
}

const MAX_FIELD = 200;
const clip = (value?: string) => (typeof value === "string" ? value.slice(0, MAX_FIELD) : value);

/** app/api/analytics/route.ts, line for line. */
async function analytics(request: Request): Promise<Response | null> {
  // Read first, counted after: an advertisement's view or click goes to the
  // app untouched (it writes the content store, lib/admin-content.ts, which is
  // too big to bundle twice), so it must not be counted here as well.
  const raw = await request.json().catch(() => null) as {
    type?: string;
    value?: string;
    id?: string;
    found?: number;
    kind?: string;
    slug?: string;
  } | null;
  if (raw && (raw.type === "promotion_view" || raw.type === "promotion_click")) return null;

  const { rateLimit, requesterKey } = await import("./rate-limit");
  const gate = await rateLimit(`analytics:${requesterKey(nextLikeHeaders(request))}`, { limit: 600, windowSeconds: 60 * 60 });
  if (!gate.ok) return empty(204);

  if (!raw) {
    return json({ ok: false }, { status: 400 });
  }
  const site = await import("./site-analytics");
  const { isGrowthEvent, isGrowthPublicPath } = await import("./growth-events");
  const body = { ...raw, value: clip(raw.value), id: clip(raw.id), kind: clip(raw.kind), slug: clip(raw.slug) };
  if (body.type === "page_view" || body.type === "search") {
    if (typeof body.value !== "string") return json({ ok: false }, { status: 400 });
    if (body.type === "page_view") {
      if (isGrowthPublicPath(body.value)) await site.trackPageView(body.value);
    }
    else await site.trackSearch(body.value, typeof body.found === "number" ? body.found : undefined);
  }
  else if (body.type === "growth_event") {
    if (!isGrowthEvent(body.value)) return json({ ok: false }, { status: 400 });
    await site.trackGrowthEvent(body.value);
  }
  else if (body.type === "sample_copy") {
    if (typeof raw.value !== "string" || !(await site.trackSampleCopy(raw.value))) {
      return json({ ok: false }, { status: 400 });
    }
  }
  else if (body.type === "search_select") {
    if (typeof body.kind !== "string") return json({ ok: false }, { status: 400 });
    await site.trackSearchSelection(body.kind);
    if (body.kind === "Vacation destination" && typeof body.slug === "string") {
      await site.trackDestinationOpen(body.slug);
    }
  }
  else if (body.type === "destination_open") {
    if (typeof body.slug !== "string") return json({ ok: false }, { status: 400 });
    await site.trackDestinationOpen(body.slug);
  }
  else return json({ ok: false }, { status: 400 });
  return json({ ok: true });
}
