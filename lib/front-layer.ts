/**
 * Light front layer: API, sign-in, identity, native trip, claims and health
 * answered without loading the Next/OpenNext handler.
 *
 * The route modules are imported only for the path being answered, and those
 * modules no longer import next/server at runtime. A path this layer does not
 * own returns null, and the Worker then loads Next.
 */
import { hostMayUsePrerendered, lockCovers } from "./prerendered-front";
import { applySiteResponseHeaders, NEXT_ROUTER_VARY } from "./response-headers";
import { asNextRequest } from "./light-trip-api";
import { searchHref, tabFromType, SEARCH_LINK_KEYS } from "./travel-tabs";

const NATIVE_TRIP = /^\/api\/native\/v1\/trips\/([A-Za-z0-9_-]{1,128})(\/export)?$/;

const EXACT: Record<string, readonly string[]> = {
  "/api/health": ["GET"],
  "/api/account/login": ["POST"],
  "/api/native/v1/identity/login": ["POST"],
  "/api/native/v1/identity/switch-trip": ["POST"],
  "/api/native/v1/identity/google": ["POST"],
  "/api/native/v1/identity/me": ["GET"],
  "/api/native/v1/identity/redeem": ["POST"],
  "/api/native/v1/identity/refresh": ["POST"],
  "/api/native/v1/identity/revoke": ["POST"],
  "/api/trip-identity/claim": ["POST"],
  "/api/trip-identity/duplicates": ["GET"],
  "/api/trip-identity/forget": ["POST"],
  "/api/trip-identity/me": ["GET", "POST", "PATCH"],
  "/api/trip-identity/members": ["GET", "POST"],
  "/api/trip-identity/merge": ["GET", "POST"],
  "/api/trip-identity/merge/undo": ["POST"],
};

export function frontLayerOwns(request: { method: string; url: string; headers: { get(name: string): string | null } }): boolean {
  let url: URL;
  try { url = new URL(request.url); } catch { return false; }
  if (!hostMayUsePrerendered(request.headers.get("host") ?? url.host)) return false;
  if (url.searchParams.has("preview")) return false;
  const trip = NATIVE_TRIP.exec(url.pathname);
  if (trip) return request.method === "GET";
  const methods = EXACT[url.pathname];
  if (!methods) return false;
  return methods.includes(request.method);
}

function withSiteHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  applySiteResponseHeaders(headers);
  if (!headers.has("vary")) headers.set("vary", NEXT_ROUTER_VARY);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function dispatch(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  const nextRequest = asNextRequest(request);
  const trip = NATIVE_TRIP.exec(path);
  if (trip) {
    const params = Promise.resolve({ shareId: decodeURIComponent(trip[1]) });
    if (trip[2]) {
      const { GET } = await import("../app/api/native/v1/trips/[shareId]/export/route");
      return GET(nextRequest as never, { params });
    }
    const { GET } = await import("../app/api/native/v1/trips/[shareId]/route");
    return GET(nextRequest as never, { params });
  }
  if (path === "/api/health") {
    const { GET } = await import("../app/api/health/route");
    return GET(nextRequest as never);
  }
  if (path === "/api/account/login") {
    const { POST } = await import("../app/api/account/login/route");
    return POST(nextRequest as never);
  }
  if (path === "/api/native/v1/identity/switch-trip") return (await import("../app/api/native/v1/identity/switch-trip/route")).POST(nextRequest as never);
  if (path === "/api/native/v1/identity/login") return (await import("../app/api/native/v1/identity/login/route")).POST(nextRequest as never);
  if (path === "/api/native/v1/identity/google") return (await import("../app/api/native/v1/identity/google/route")).POST(nextRequest as never);
  if (path === "/api/native/v1/identity/me") return (await import("../app/api/native/v1/identity/me/route")).GET(nextRequest as never);
  if (path === "/api/native/v1/identity/redeem") return (await import("../app/api/native/v1/identity/redeem/route")).POST(nextRequest as never);
  if (path === "/api/native/v1/identity/refresh") return (await import("../app/api/native/v1/identity/refresh/route")).POST(nextRequest as never);
  if (path === "/api/native/v1/identity/revoke") return (await import("../app/api/native/v1/identity/revoke/route")).POST(nextRequest as never);
  if (path === "/api/trip-identity/claim") return (await import("../app/api/trip-identity/claim/route")).POST(nextRequest as never);
  if (path === "/api/trip-identity/forget") return (await import("../app/api/trip-identity/forget/route")).POST(nextRequest as never);
  if (path === "/api/trip-identity/duplicates") return (await import("../app/api/trip-identity/duplicates/route")).GET(nextRequest as never);
  if (path === "/api/trip-identity/members") {
    const route = await import("../app/api/trip-identity/members/route");
    return request.method === "GET" ? route.GET(nextRequest as never) : route.POST(nextRequest as never);
  }
  if (path === "/api/trip-identity/merge") {
    const route = await import("../app/api/trip-identity/merge/route");
    return request.method === "GET" ? route.GET(nextRequest as never) : route.POST(nextRequest as never);
  }
  if (path === "/api/trip-identity/merge/undo") return (await import("../app/api/trip-identity/merge/undo/route")).POST(nextRequest as never);
  if (path === "/api/trip-identity/me") {
    const route = await import("../app/api/trip-identity/me/route");
    return request.method === "PATCH" ? route.PATCH(nextRequest as never) : route.GET(nextRequest as never);
  }
  return null;
}

function firstParam(params: URLSearchParams, key: string): string | undefined {
  const value = params.get(key);
  return value || undefined;
}

/** Same 308 as app/book/page.tsx, without loading Next. */
export function bookRedirect(request: Request): Response | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  let url: URL;
  try { url = new URL(request.url); } catch { return null; }
  if (url.pathname !== "/book") return null;
  if (!hostMayUsePrerendered(request.headers.get("host") ?? url.host)) return null;
  if (request.headers.get("rsc") || request.headers.get("next-router-prefetch")) return null;
  const first = (key: string) => firstParam(url.searchParams, key);
  const tab = tabFromType(first("type") ?? first("tab") ?? (first("kind") === "cars" ? "cars" : undefined));
  const location = tab
    ? searchHref(tab, Object.fromEntries(SEARCH_LINK_KEYS.map((k) => [k, first(k)])))
    : "/?type=flights#search";
  return new Response(null, { status: 308, headers: { location } });
}

export async function serveFrontLayer(request: Request): Promise<Response | null> {
  const book = bookRedirect(request);
  if (book) {
    if (await lockCovers("/book")) return null;
    return withSiteHeaders(book);
  }
  if (!frontLayerOwns(request)) return null;
  const path = new URL(request.url).pathname;
  // Health stays reachable while the site is locked, as in the middleware.
  if (path !== "/api/health" && await lockCovers(path)) return null;
  const answer = await dispatch(request);
  if (!answer) return null;
  return withSiteHeaders(answer);
}
