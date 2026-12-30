/**
 * The trip app's call, chat and "who" routes, answered by the Worker without
 * starting Next (free plan CPU).
 *
 * WHY. On an isolate's first request that needs Next, loading the Next server
 * costs 200-300 ms of CPU (cloudflare-worker.ts). The Tester saw that as
 * $workers.cpuTimeMs spikes of 220-630 ms on call start, join and end, 297 ms
 * on chat and 446 ms on who, while the same routes cost 15-45 ms once the
 * isolate was warm. These routes are answered here with the route's own
 * handler, so a cold isolate never starts Next for them.
 *
 * SAME ANSWERS. The handlers are the routes' own (lib/trip-call-route.ts,
 * app/api/trip-group/route.ts, app/api/trip-identity/who/route.ts), so every
 * auth check, status code and body is unchanged. The request gets what
 * NextRequest adds: `cookies` read from the Cookie header (decoded once, as
 * Next does) and `nextUrl`. The headers get X-Forwarded-For "::1" when there
 * was none, as OpenNext does. The answer gets the site headers and the router
 * Vary that Next adds. Work after the answer (pushes) goes to this request's
 * ctx.waitUntil.
 *
 * Only the public www host and workers.dev previews, like lib/light-api.ts.
 * Anything else, or an error before an answer, goes to the app.
 */
import { hostMayUsePrerendered } from "./prerendered-front";
import { applySiteResponseHeaders, NEXT_ROUTER_VARY } from "./response-headers";
import { runWithBackground } from "./background-work";

const ROUTES: Record<string, string> = {
  "/api/trip-group/calls": "POST",
  "/api/trip-group": "POST",
  "/api/companion/chat": "POST",
  "/api/trip-group/packing": "POST",
  "/api/trip-group/suggestions": "POST",
  "/api/trip-group/days": "POST",
  "/api/trip-group/ai-link": "POST",
  "/api/trip-group/sharing": "POST",
  "/api/native/v1/saved-bookings": "GET",
  "/api/native/v1/saved-bookings/ack": "POST",
  "/api/native/v1/auth/2fa": "POST",
  "/api/save-booking": "POST",
  "/api/ai/trip": "GET",
  "/api/trip-identity/who": "GET",
  "/api/account/me": "GET",
  "/api/account/trips": "GET",
  "/api/account/templates": "GET",
  "/api/account/traveler-profile": "GET",
  "/api/account/itinerary": "GET",
  "/api/account/itinerary/comments": "GET",
  "/api/account/itinerary/shared": "GET",
  "/api/account/itinerary/votes": "GET",
  "/api/account/itinerary/favorites": "GET",
  "/api/account/shared-with-me": "GET",
  "/api/account/branding": "GET",
  "/api/native/v1/profile": "GET",
  "/api/trip-group/airport-lead": "GET",
  "/api/account/wallet": "GET",
  "/api/weather": "GET",
};

export function isLightTripRequest(request: { method: string; url: string; headers: { get(name: string): string | null } }): boolean {
  let url: URL;
  try { url = new URL(request.url); } catch { return false; }
  if (/^\/api\/client-form\/[A-Za-z0-9_-]{6,128}$/.test(url.pathname)) {
    if (request.method !== "GET") return false;
    return hostMayUsePrerendered(request.headers.get("host") ?? url.host);
  }
  const method = ROUTES[url.pathname];
  if (!method) return false;
  if (url.pathname === "/api/account/traveler-profile" || url.pathname === "/api/native/v1/profile") { if (request.method !== "GET" && request.method !== "PUT") return false; }
  else if (url.pathname === "/api/trip-group/airport-lead") { if (request.method !== "GET" && request.method !== "POST") return false; }
  else if (url.pathname === "/api/account/itinerary") { if (request.method !== "GET" && request.method !== "POST") return false; }
  else if (url.pathname === "/api/trip-group/suggestions") { if (request.method !== "GET" && request.method !== "POST" && request.method !== "DELETE") return false; }
  else if (url.pathname === "/api/trip-group/ai-link" || url.pathname === "/api/trip-group/sharing" || url.pathname === "/api/native/v1/auth/2fa" || url.pathname === "/api/companion/chat") { if (request.method !== "GET" && request.method !== "POST") return false; }
  else if (request.method !== method) return false;
  return hostMayUsePrerendered(request.headers.get("host") ?? url.host);
}

/** Cookies as NextRequest.cookies reads them: split on ";", decoded once. */
export { cookieReader } from "./cookie-reader";
import { cookieReader } from "./cookie-reader";

export function asNextRequest(request: Request): Request {
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  if (!headers.has("x-forwarded-for")) headers.set("x-forwarded-for", "::1");
  // A GET or HEAD can still arrive with a body. The Request constructor rejects
  // that ("Request with GET/HEAD method cannot have body"), and the Worker then
  // falls back to Next, which costs a few hundred ms of CPU. Drop the body.
  const method = request.method.toUpperCase();
  // Clone before taking the stream. Passing request.body into a new Request
  // disturbs the original, and a later fallback to Next then throws
  // "Body has already been used" (Cloudflare 1101).
  const source = method === "GET" || method === "HEAD" ? request : request.clone();
  const body = method === "GET" || method === "HEAD" ? undefined : source.body;
  const copy = new Request(url, body ? { method: request.method, headers, body, duplex: "half" } as RequestInit : { method: request.method, headers });
  Object.defineProperty(copy, "cookies", { value: cookieReader(headers.get("cookie")) });
  Object.defineProperty(copy, "nextUrl", { value: url });
  return copy;
}

function withSiteHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  applySiteResponseHeaders(headers);
  if (!headers.has("vary")) headers.set("vary", NEXT_ROUTER_VARY);
  if (!headers.has("x-robots-tag")) headers.set("x-robots-tag", "noindex");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export async function serveLightTripApi(request: Request, waitUntil: (promise: Promise<unknown>) => void): Promise<Response | null> {
  if (!isLightTripRequest(request)) return null;
  const path = new URL(request.url).pathname;
  const nextRequest = asNextRequest(request);
  const answer = await runWithBackground(waitUntil, async () => {
    if (path.startsWith("/api/client-form/")) {
      const { serveLightClientFormGet } = await import("./light-client-form");
      return serveLightClientFormGet(nextRequest, decodeURIComponent(path.slice("/api/client-form/".length)));
    }
    if (path === "/api/trip-group/calls") {
      const { handleTripCall } = await import("./trip-call-route");
      return handleTripCall(nextRequest as never);
    }
    if (path === "/api/trip-group") {
      const { POST } = await import("../app/api/trip-group/route");
      return POST(nextRequest as never);
    }
    if (path === "/api/companion/chat") {
      const route = await import("../app/api/companion/chat/route");
      if (request.method === "GET") return route.GET(nextRequest as never);
      return route.POST(nextRequest as never);
    }
    if (path === "/api/trip-group/packing") {
      const { POST } = await import("../app/api/trip-group/packing/route");
      return POST(nextRequest as never);
    }
    if (path === "/api/trip-group/suggestions") {
      const route = await import("../app/api/trip-group/suggestions/route");
      return nextRequest.method === "GET" ? route.GET(nextRequest as never) : nextRequest.method === "DELETE" ? route.DELETE(nextRequest as never) : route.POST(nextRequest as never);
    }
    if (path === "/api/trip-group/ai-link") {
      const route = await import("../app/api/trip-group/ai-link/route");
      return nextRequest.method === "GET" ? route.GET(nextRequest as never) : route.POST(nextRequest as never);
    }
    if (path === "/api/trip-group/sharing") {
      const route = await import("../app/api/trip-group/sharing/route");
      return nextRequest.method === "GET" ? route.GET(nextRequest as never) : route.POST(nextRequest as never);
    }
    if (path === "/api/native/v1/saved-bookings") {
      const { GET } = await import("../app/api/native/v1/saved-bookings/route");
      return GET(nextRequest as never);
    }
    if (path === "/api/native/v1/saved-bookings/ack") {
      const { POST } = await import("../app/api/native/v1/saved-bookings/ack/route");
      return POST(nextRequest as never);
    }
    if (path === "/api/native/v1/auth/2fa") {
      const route = await import("../app/api/native/v1/auth/2fa/route");
      return nextRequest.method === "GET" ? route.GET(nextRequest) : route.POST(nextRequest);
    }
    if (path === "/api/save-booking") {
      const { POST } = await import("../app/api/save-booking/route");
      return POST(nextRequest);
    }
    if (path === "/api/ai/trip") {
      const { GET } = await import("../app/api/ai/trip/route");
      return GET(nextRequest);
    }
    if (path === "/api/trip-group/days") {
      const { POST } = await import("../app/api/trip-group/days/route");
      return POST(nextRequest as never);
    }
    if (path === "/api/account/me") {
      const { serveAccountMe } = await import("./light-account-me");
      return serveAccountMe(nextRequest);
    }
    if (path === "/api/account/traveler-profile") {
      const { serveTravelerProfile } = await import("./light-traveler-profile");
      return serveTravelerProfile(nextRequest);
    }
    if (path === "/api/account/trips") {
      const { serveAccountTripsGet } = await import("./light-trips-api");
      return serveAccountTripsGet(nextRequest);
    }
    if (path === "/api/account/templates") {
      const { serveAccountTemplatesGet } = await import("./light-templates-api");
      return serveAccountTemplatesGet(nextRequest);
    }
    if (path === "/api/account/itinerary") {
      const { serveAccountItinerary } = await import("./light-itinerary-api");
      return serveAccountItinerary(nextRequest);
    }
    if (path === "/api/account/itinerary/comments") {
      const { serveAccountCommentsGet } = await import("./light-itinerary-social");
      return serveAccountCommentsGet(nextRequest);
    }
    if (path === "/api/account/itinerary/shared") {
      const { serveAccountSharedGet } = await import("./light-itinerary-social");
      return serveAccountSharedGet(nextRequest);
    }
    if (path === "/api/account/itinerary/votes") {
      const { serveAccountVotesGet } = await import("./light-itinerary-social");
      return serveAccountVotesGet(nextRequest);
    }
    if (path === "/api/account/itinerary/favorites") {
      const { serveAccountFavoritesGet } = await import("./light-itinerary-social");
      return serveAccountFavoritesGet(nextRequest);
    }
    if (path === "/api/account/shared-with-me") {
      const { serveSharedWithMeGet } = await import("./light-account-lists");
      return serveSharedWithMeGet(nextRequest);
    }
    if (path === "/api/account/branding") {
      const { serveBrandingGet } = await import("./light-account-lists");
      return serveBrandingGet(nextRequest);
    }
    if (path === "/api/native/v1/profile") {
      const route = await import("../app/api/native/v1/profile/route");
      return nextRequest.method === "PUT" ? route.PUT(nextRequest as never) : route.GET(nextRequest as never);
    }
    if (path === "/api/trip-group/airport-lead") {
      const route = await import("../app/api/trip-group/airport-lead/route");
      return nextRequest.method === "POST" ? route.POST(nextRequest as never) : route.GET(nextRequest as never);
    }
    if (path === "/api/account/wallet") {
      const { serveLightAccountWalletGet } = await import("./light-account-wallet");
      return serveLightAccountWalletGet(nextRequest);
    }
    if (path === "/api/weather") {
      const { serveLightWeather } = await import("./light-weather");
      return serveLightWeather(nextRequest);
    }
    if (path === "/api/trip-identity/who" && process.env.WGI_TRAVELER_CODES === "1") {
      // A share this isolate already answered 404 for: same 404, no heavy imports, no store reads.
      const { isRememberedWhoMiss, whoNotFoundResponse } = await import("./who-miss-memory");
      const share = new URL(request.url).searchParams.get("share") ?? "";
      if (share && isRememberedWhoMiss(share)) return whoNotFoundResponse();
    }
    const { serveLightWho } = await import("./light-who-api");
    return serveLightWho(nextRequest, waitUntil);
  });
  return withSiteHeaders(answer);
}
