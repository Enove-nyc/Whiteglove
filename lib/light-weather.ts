/**
 * GET /api/weather without starting Next.
 * Same statuses, body and cache headers as app/api/weather/route.ts.
 */
import { rateLimit } from "./rate-limit";
import { WEATHER_CREDIT, httpDate, lookupForecast, maxAgeSeconds, parsePoint, type StoredForecast } from "./weather-proxy";

const LIMIT = { limit: 60, windowSeconds: 60 };

function callerIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for") || "";
  return headers.get("cf-connecting-ip")?.trim() || forwarded.split(",")[0].trim() || headers.get("x-real-ip")?.trim() || "unknown";
}

function fail(status: number, error: string, message: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  return Response.json({ error, message, ...extra }, { status, headers: { "cache-control": "no-store", ...headers } });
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

export async function serveLightWeather(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const flood = await rateLimit(`weather:${callerIp(request.headers)}`, LIMIT);
  if (!flood.ok) {
    return fail(429, "rate_limited", "Too many weather requests. Try again shortly.", { retryAfter: flood.retryAfter }, { "retry-after": String(flood.retryAfter) });
  }
  const point = parsePoint(url.searchParams.get("lat"), url.searchParams.get("lon"));
  if (!point.ok) return fail(400, "invalid_coordinates", point.reason);
  const result = await lookupForecast(point);
  if (!result.ok) return fail(502, "weather_unavailable", "The weather service is not answering right now.");
  const now = Date.now();
  const headers = successHeaders(result.value, now, result.source);
  if (sameMoment(request.headers.get("if-modified-since"), result.value.lastModified)) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(result.value.body, { status: 200, headers });
}
