/**
 * /private-booking/review without starting Next (free plan: 10 ms of CPU).
 *
 * The page reads the request for the Duffel banner and the preview mock flag,
 * so Next rendered it on every visit: 450-1000 ms of CPU on a preview. The
 * four banners are prerendered twins; this file picks the one that matches
 * the token selected for this request and serves the HTML from assets.
 *
 * ?mock=1 stays on Next: that screen is the preview mock, not the review.
 */
import { duffelModeLabel, inspectConfiguredDuffelToken } from "./duffel-token";
import { getBookingOrigin, hasBookingAccess, isPreviewBookingHost } from "./private-booking";
import { applySiteResponseHeaders } from "./response-headers";
import { assetFetchPath, htmlAssetPath } from "./prerendered-front";

type AssetsLike = { fetch(request: Request): Promise<Response> };

function cookieReader(request: Request) {
  const cookie = request.headers.get("cookie") ?? "";
  return {
    headers: request.headers,
    cookies: {
      get(name: string) {
        const match = cookie.match(new RegExp("(?:^|; )" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "=([^;]*)"));
        return match ? { value: decodeURIComponent(match[1]) } : undefined;
      },
    },
  };
}

export function reviewTwinMode(request: Request): "live" | "test" | "blocked" | "unavailable" {
  const label = duffelModeLabel(inspectConfiguredDuffelToken(request.headers));
  if (label === "LIVE") return "live";
  if (label === "TEST") return "test";
  if (label === "BLOCKED") return "blocked";
  return "unavailable";
}

export async function serveLightBookingReview(request: Request, assets: AssetsLike | undefined): Promise<Response | null> {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  let url: URL;
  try { url = new URL(request.url); } catch { return null; }
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (path !== "/private-booking/review") return null;
  if (url.searchParams.get("mock") === "1") return null;
  if (!assets) return null;

  const preview = isPreviewBookingHost(request.headers);
  const bookingOrigin = getBookingOrigin(request.headers);
  if (!preview && !bookingOrigin) return null;
  if (bookingOrigin && !preview && !(await hasBookingAccess(cookieReader(request)))) {
    const login = new URL("/private-booking/access", bookingOrigin);
    return Response.redirect(login, 307);
  }

  const mode = reviewTwinMode(request);
  const asset = htmlAssetPath(`/static-variant/private-booking-review/${mode}`);
  let fetched = await assets.fetch(new Request(new URL(assetFetchPath(asset), url.origin), { method: request.method }));
  if (fetched.status !== 200 && fetched.status !== 304) {
    fetched = await assets.fetch(new Request(new URL(asset, url.origin), { method: request.method }));
  }
  if (fetched.status !== 200 && fetched.status !== 304) return null;
  const headers = new Headers();
  applySiteResponseHeaders(headers);
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("cache-control", "private, no-cache, no-store, max-age=0, must-revalidate");
  headers.set("x-robots-tag", "noindex, nofollow");
  headers.set("referrer-policy", "no-referrer");
  headers.set("x-wg-prerendered", "asset");
  headers.set("x-wg-booking-review", mode);
  return new Response(fetched.status === 304 || request.method === "HEAD" ? null : fetched.body, { status: fetched.status, headers });
}
