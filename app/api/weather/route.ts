import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/rate-limit";
import { WEATHER_CREDIT, httpDate, lookupForecast, maxAgeSeconds, parsePoint, type StoredForecast } from "@/lib/weather-proxy";

export const dynamic = "force-dynamic";

/**
 * GET /api/weather?lat=&lon= — F-034 weather proxy for the companion app.
 *
 * No auth. The body is MET Norway Locationforecast 2.0 compact JSON,
 * unchanged. The weather at a public coordinate is public, so responses are
 * `public` and cacheable until MET's Expires. Details: lib/weather-proxy.ts.
 *
 * Errors (JSON `{ error, message }`, `cache-control: no-store`):
 * - 400 `invalid_coordinates`  missing, not a number, or out of range
 * - 429 `rate_limited`         too many requests from this address; `retryAfter` seconds
 * - 502 `weather_unavailable`  MET failed and we hold no earlier copy
 */

const LIMIT = { limit: 60, windowSeconds: 60 };

function callerIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for") || "";
  // On Cloudflare the visitor's address is cf-connecting-ip.
  return headers.get("cf-connecting-ip")?.trim() || forwarded.split(",")[0].trim() || headers.get("x-real-ip")?.trim() || "unknown";
}

function fail(status: number, error: string, message: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  return NextResponse.json({ error, message, ...extra }, { status, headers: { "cache-control": "no-store", ...headers } });
}

function sameMoment(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  return Number.isFinite(ta) && Number.isFinite(tb) && ta === tb;
}

function successHeaders(value: StoredForecast, now: number, source: string): Record<string, string> {
  const maxAge = maxAgeSeconds(value, now);
  const headers: Record<string, string> = {
    "content-type": value.contentType.includes("json") ? value.contentType : "application/json",
    "cache-control": `public, max-age=${maxAge}`,
    expires: httpDate(Math.max(value.expiresAt, now)),
    "x-weather-credit": WEATHER_CREDIT,
    "x-weather-updated-at": value.updatedAt,
    "x-weather-cache": source,
  };
  if (value.lastModified) headers["last-modified"] = value.lastModified;
  return headers;
}

export async function GET(request: NextRequest) {
  const flood = await rateLimit(`weather:${callerIp(request.headers)}`, LIMIT);
  if (!flood.ok) {
    return fail(429, "rate_limited", "Too many weather requests. Try again shortly.", { retryAfter: flood.retryAfter }, { "retry-after": String(flood.retryAfter) });
  }

  const point = parsePoint(request.nextUrl.searchParams.get("lat"), request.nextUrl.searchParams.get("lon"));
  if (!point.ok) return fail(400, "invalid_coordinates", point.reason);

  const result = await lookupForecast(point);
  if (!result.ok) return fail(502, "weather_unavailable", "The weather service is not answering right now.");

  const now = Date.now();
  const headers = successHeaders(result.value, now, result.source);
  if (sameMoment(request.headers.get("if-modified-since"), result.value.lastModified)) {
    return new NextResponse(null, { status: 304, headers });
  }
  return new NextResponse(result.value.body, { status: 200, headers });
}
