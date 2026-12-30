/**
 * Driving times for the itinerary planner, from OpenRouteService.
 * Shared by the Next route and the Worker's light entry so a cached answer
 * never starts Next (free plan: 10 ms of CPU).
 */
import { orsChainCached, type OrsCacheStatus } from "./ors-drive";

/** Matches travelLegKey() in data/itinerary.ts and legKey() in lib/road-times.ts. */
function legKey(from: string, to: string): string {
  return `${from.trim()}>${to.trim()}`;
}

type LatLng = { lat: number; lng: number };

function parseCoords(value: string): LatLng | null {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(value);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

// A short-lived cache. Roads do not change hour to hour, and one traveler
// re-planning a route should not ask for the same leg over and over.
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX = 4000;
const cache = new Map<string, { minutes: number; source: Source; at: number }>();

type Source = "ors";

function cacheGet(key: string) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return hit;
}

function cacheSet(key: string, minutes: number, source: Source) {
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { minutes, source, at: Date.now() });
}

/**
 * Parking, finding the entrance and setting off again. Real and unavoidable,
 * and left out of every routing engine's door-to-door number.
 */
const STOP_OVERHEAD_MINS = 10;

const MAX_CHAINS = 40;
const MAX_CHAIN_POINTS = 25;

export type RouteTimesResult =
  | { status: 400; body: { error: string } }
  | { status: 200; body: { times: Record<string, number>; sources: Record<string, Source>; engine: Source | null; partial?: boolean }; cache: OrsCacheStatus };

export async function answerRouteTimes(request: Request): Promise<RouteTimesResult> {
  let body: { chains?: unknown; date?: unknown };
  try {
    body = await request.json() as { chains?: unknown; date?: unknown };
  } catch {
    return { status: 400, body: { error: "Expected a JSON body." } };
  }

  const rawChains = Array.isArray(body.chains) ? body.chains : [];
  if (!rawChains.length) return { status: 200, body: { times: {}, sources: {}, engine: null }, cache: "memory" };

  const times: Record<string, number> = {};
  const sources: Record<string, Source> = {};
  let engine: Source | null = null;
  let anyFailed = false;
  let cache: OrsCacheStatus = "memory";
  const noteCache = (status: OrsCacheStatus) => {
    if (status === "miss") cache = "miss";
    else if (status === "redis" && cache !== "miss") cache = "redis";
  };

  const signal = AbortSignal.timeout(12_000);

  for (const raw of rawChains.slice(0, MAX_CHAINS)) {
    if (!Array.isArray(raw)) continue;
    const labels = raw.filter((v): v is string => typeof v === "string").slice(0, MAX_CHAIN_POINTS);
    const points = labels.map(parseCoords);
    if (points.length < 2 || points.some((p) => !p)) continue;
    const chain = points as LatLng[];

    const needed = labels.slice(1).some((to, i) => !cacheGet(legKey(labels[i], to)));
    if (!needed) {
      labels.slice(1).forEach((to, i) => {
        const hit = cacheGet(legKey(labels[i], to))!;
        times[legKey(labels[i], to)] = hit.minutes;
        sources[legKey(labels[i], to)] = hit.source;
        engine ??= hit.source;
      });
      continue;
    }

    let minutes: number[] | null = null;
    try {
      const looked = await orsChainCached(chain, signal);
      minutes = looked.minutes;
      noteCache(looked.cache);
    } catch (error) {
      console.error("[route-times] OpenRouteService failed:", error);
      noteCache("miss");
    }
    if (!minutes) {
      anyFailed = true;
      continue;
    }

    minutes.forEach((m, i) => {
      const key = legKey(labels[i], labels[i + 1]);
      const total = Math.round(m) + STOP_OVERHEAD_MINS;
      times[key] = total;
      sources[key] = "ors";
      cacheSet(key, total, "ors");
    });
    engine ??= "ors";
  }

  return { status: 200, body: { times, sources, engine, partial: anyFailed }, cache };
}
