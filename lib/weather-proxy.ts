/**
 * F-034: weather proxy for the companion app, GET /api/weather?lat=&lon=.
 *
 * The app used to call Open-Meteo directly; Open-Meteo's free tier is
 * non-commercial only. MET Norway Locationforecast 2.0 is free for commercial
 * use on conditions, and this module keeps them:
 * - an identifying User-Agent with a contact address on every upstream call
 *   (MET blocks unidentified traffic without warning);
 * - coordinates rounded to 4 decimals (5+ decimals can get a 403, and rounding
 *   makes nearby callers share one cached copy);
 * - nothing is asked of MET again before the `Expires` it sent, and when it is
 *   asked again the stored `Last-Modified` goes back as `If-Modified-Since`,
 *   so an unchanged forecast is a bodyless 304;
 * - a proxy, so travelers' IP addresses never reach MET.
 *
 * THE BODY IS PASSED THROUGH UNCHANGED (App Builder spec, Dec 8): the app gets
 * MET's compact JSON exactly as MET sent it and builds its own daily summary.
 * Nothing here parses the forecast, which also keeps the CPU cost near zero on
 * the free Worker's 10 ms budget.
 *
 * WHERE COPIES LIVE, cheapest first:
 * 1. this isolate's memory,
 * 2. the Cloudflare Cache API (caches.default; one copy per data center),
 * 3. the existing Upstash Redis (shared by every data center),
 * so many travelers at one place cause one upstream call per Expires window.
 * All three are free. Every store is best-effort: if one fails it is a miss.
 */

export const MET_COMPACT_URL = "https://api.met.no/weatherapi/locationforecast/2.0/compact";
/** MET terms: identify the application and give a contact. The address is the site's public contact inbox (lib/site-brand-core.ts). */
export const MET_USER_AGENT = "WhiteGloveItineraries/1.0 whitegloveitineraries.com contact@whitegloveitineraries.com";
/** What the app must show wherever it shows this weather (CC BY 4.0). */
export const WEATHER_CREDIT = "Weather: MET Norway (CC BY 4.0)";

/** When MET sends no usable Expires: hold the copy this long before asking again. */
export const DEFAULT_FRESH_SECONDS = 30 * 60;
/** Never treat a copy as fresh for longer than this, whatever Expires says. */
export const MAX_FRESH_SECONDS = 6 * 60 * 60;
/** How long stores keep a copy, so an expired one can still be revalidated with If-Modified-Since or served if MET is down. */
export const KEEP_SECONDS = 24 * 60 * 60;
export const UPSTREAM_TIMEOUT_MS = 8000;

export type StoredForecast = {
  /** MET's compact JSON, exactly as received. */
  body: string;
  /** MET's Last-Modified header, verbatim (sent back as If-Modified-Since). */
  lastModified: string | null;
  /** When MET's data was produced or we fetched it (ISO). */
  updatedAt: string;
  /** MET's Expires as epoch ms: do not call MET again before this. */
  expiresAt: number;
  contentType: string;
};

export type ForecastStore = {
  name: "memory" | "edge" | "redis";
  get(key: string): Promise<StoredForecast | null>;
  put(key: string, value: StoredForecast): Promise<void>;
};

// ---- coordinates -----------------------------------------------------

const COORD = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;

export type ParsedPoint = { ok: true; lat: string; lon: string; key: string } | { ok: false; reason: string };

/** Validates lat/lon and rounds both to 4 decimals. Strings keep the exact 4-decimal form sent upstream. */
export function parsePoint(latRaw: string | null, lonRaw: string | null): ParsedPoint {
  if (latRaw === null || lonRaw === null || latRaw.trim() === "" || lonRaw.trim() === "") return { ok: false, reason: "lat and lon are required" };
  const lat = latRaw.trim();
  const lon = lonRaw.trim();
  if (!COORD.test(lat) || !COORD.test(lon)) return { ok: false, reason: "lat and lon must be decimal numbers" };
  const latN = Number(lat);
  const lonN = Number(lon);
  if (Math.abs(latN) > 90) return { ok: false, reason: "lat must be between -90 and 90" };
  if (Math.abs(lonN) > 180) return { ok: false, reason: "lon must be between -180 and 180" };
  const rLat = round4(latN);
  const rLon = round4(lonN);
  return { ok: true, lat: rLat, lon: rLon, key: `${rLat},${rLon}` };
}

function round4(n: number): string {
  const r = Math.round(n * 1e4) / 1e4;
  return (r === 0 ? 0 : r).toFixed(4);
}

export function metUrl(lat: string, lon: string): string {
  return `${MET_COMPACT_URL}?lat=${lat}&lon=${lon}`;
}

// ---- stores ------------------------------------------------------------

const MEMORY_MAX = 200;
const memory = new Map<string, StoredForecast>();

export const memoryStore: ForecastStore = {
  name: "memory",
  async get(key) {
    return memory.get(key) ?? null;
  },
  async put(key, value) {
    memory.delete(key);
    memory.set(key, value);
    if (memory.size > MEMORY_MAX) {
      const oldest = memory.keys().next().value;
      if (oldest !== undefined) memory.delete(oldest);
    }
  },
};

type EdgeCache = { match(key: string): Promise<Response | undefined>; put(key: string, response: Response): Promise<void> };

function edgeCache(): EdgeCache | null {
  const c = (globalThis as unknown as { caches?: { default?: EdgeCache } }).caches?.default;
  return c && typeof c.match === "function" && typeof c.put === "function" ? c : null;
}

const edgeKey = (key: string) => `https://weather-proxy.internal/met-locationforecast-2.0/${key}`;

/** Cloudflare Cache API. Metadata rides in headers of the stored copy only; it is never sent to the app. */
export const edgeStore: ForecastStore = {
  name: "edge",
  async get(key) {
    const cache = edgeCache();
    if (!cache) return null;
    try {
      const hit = await cache.match(edgeKey(key));
      if (!hit) return null;
      const expiresAt = Number(hit.headers.get("x-met-expires-at"));
      if (!Number.isFinite(expiresAt)) return null;
      return {
        body: await hit.text(),
        lastModified: hit.headers.get("x-met-last-modified"),
        updatedAt: hit.headers.get("x-met-updated-at") ?? new Date(0).toISOString(),
        expiresAt,
        contentType: hit.headers.get("x-met-content-type") ?? "application/json",
      };
    } catch {
      return null;
    }
  },
  async put(key, value) {
    const cache = edgeCache();
    if (!cache) return;
    const headers = new Headers({
      "content-type": "application/json",
      "cache-control": `public, max-age=${KEEP_SECONDS}`,
      "x-met-expires-at": String(value.expiresAt),
      "x-met-updated-at": value.updatedAt,
      "x-met-content-type": value.contentType,
    });
    if (value.lastModified) headers.set("x-met-last-modified", value.lastModified);
    try {
      await cache.put(edgeKey(key), new Response(value.body, { headers }));
    } catch {
      /* best effort */
    }
  },
};

function redisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}

const redisKey = (key: string) => `white-glove:weather:met:${key}`;

export const redisStore: ForecastStore = {
  name: "redis",
  async get(key) {
    const redis = redisConfig();
    if (!redis) return null;
    try {
      const res = await fetch(`${redis.url}/get/${encodeURIComponent(redisKey(key))}`, {
        headers: { Authorization: `Bearer ${redis.token}` },
        cache: "no-store",
      });
      if (!res.ok) return null;
      const raw = ((await res.json()) as { result?: string | null }).result;
      if (!raw) return null;
      const v = JSON.parse(raw) as StoredForecast;
      return typeof v.body === "string" && Number.isFinite(v.expiresAt) ? v : null;
    } catch {
      return null;
    }
  },
  async put(key, value) {
    const redis = redisConfig();
    if (!redis) return;
    try {
      await fetch(`${redis.url}/set/${encodeURIComponent(redisKey(key))}?EX=${KEEP_SECONDS}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${redis.token}` },
        body: JSON.stringify(value),
        cache: "no-store",
      });
    } catch {
      /* best effort */
    }
  },
};

export function defaultStores(): ForecastStore[] {
  return [memoryStore, edgeStore, redisStore];
}

// ---- upstream ----------------------------------------------------------

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

function httpDate(ms: number): string {
  return new Date(ms).toUTCString();
}

function parseHttpDate(value: string | null): number | null {
  if (!value) return null;
  const t = Date.parse(value);
  return Number.isFinite(t) ? t : null;
}

function freshUntil(expiresHeader: string | null, now: number): number {
  const t = parseHttpDate(expiresHeader);
  if (t === null || t <= now) return now + DEFAULT_FRESH_SECONDS * 1000;
  return Math.min(t, now + MAX_FRESH_SECONDS * 1000);
}

export type UpstreamResult =
  | { kind: "fresh"; value: StoredForecast }
  | { kind: "not-modified"; expiresAt: number; lastModified: string | null }
  | { kind: "error"; status: number | null };

export async function fetchMet(lat: string, lon: string, previous: StoredForecast | null, opts: { fetch?: FetchLike; now?: number } = {}): Promise<UpstreamResult> {
  const doFetch = opts.fetch ?? ((url, init) => fetch(url, init));
  const now = opts.now ?? Date.now();
  const headers: Record<string, string> = { "User-Agent": MET_USER_AGENT, Accept: "application/json", "Accept-Encoding": "gzip" };
  if (previous?.lastModified) headers["If-Modified-Since"] = previous.lastModified;
  let res: Response;
  try {
    res = await doFetch(metUrl(lat, lon), { headers, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS), redirect: "follow" });
  } catch {
    return { kind: "error", status: null };
  }
  if (res.status === 304 && previous) {
    return { kind: "not-modified", expiresAt: freshUntil(res.headers.get("expires"), now), lastModified: res.headers.get("last-modified") ?? previous.lastModified };
  }
  // 203 = deprecated product version, still usable; MET asks that it be logged.
  if (res.status === 203) console.warn("[weather-proxy] MET answered 203: Locationforecast version deprecated");
  if (res.status !== 200 && res.status !== 203) {
    if (res.status === 429 || res.status === 403) console.warn(`[weather-proxy] MET answered ${res.status}`);
    return { kind: "error", status: res.status };
  }
  let body: string;
  try {
    body = await res.text();
  } catch {
    return { kind: "error", status: res.status };
  }
  if (!body.trimStart().startsWith("{")) return { kind: "error", status: res.status };
  const lastModified = res.headers.get("last-modified");
  return {
    kind: "fresh",
    value: {
      body,
      lastModified,
      updatedAt: new Date(parseHttpDate(lastModified) ?? now).toISOString(),
      expiresAt: freshUntil(res.headers.get("expires"), now),
      contentType: res.headers.get("content-type") ?? "application/json",
    },
  };
}

// ---- the lookup --------------------------------------------------------

export type LookupResult =
  | { ok: true; value: StoredForecast; source: "memory" | "edge" | "redis" | "upstream" | "revalidated" | "stale" }
  | { ok: false; upstreamStatus: number | null };

const inflight = new Map<string, Promise<LookupResult>>();

/**
 * The forecast for a rounded point. Fresh copies are served without touching
 * MET. An expired copy is revalidated with If-Modified-Since; if MET fails,
 * the expired copy is served (marked stale). Concurrent misses in one isolate
 * share one upstream call.
 */
export async function lookupForecast(point: { lat: string; lon: string; key: string }, opts: { stores?: ForecastStore[]; fetch?: FetchLike; now?: number } = {}): Promise<LookupResult> {
  const stores = opts.stores ?? defaultStores();
  const now = opts.now ?? Date.now();

  let stored: StoredForecast | null = null;
  let foundAt = -1;
  for (let i = 0; i < stores.length; i++) {
    const v = await stores[i].get(point.key);
    if (!v) continue;
    if (!stored || v.expiresAt > stored.expiresAt) {
      stored = v;
      foundAt = i;
    }
    if (stored.expiresAt > now) break; // fresh: no need to look further
  }
  if (stored && stored.expiresAt > now) {
    // Fill the faster layers that missed.
    if (foundAt > 0) await Promise.all(stores.slice(0, foundAt).map((s) => s.put(point.key, stored!).catch(() => undefined)));
    return { ok: true, value: stored, source: stores[foundAt].name };
  }

  let job = inflight.get(point.key);
  if (!job) {
    job = refresh(point, stored, stores, opts.fetch, now).finally(() => inflight.delete(point.key));
    inflight.set(point.key, job);
  }
  return job;
}

async function refresh(point: { lat: string; lon: string; key: string }, stored: StoredForecast | null, stores: ForecastStore[], fetchImpl: FetchLike | undefined, now: number): Promise<LookupResult> {
  const up = await fetchMet(point.lat, point.lon, stored, { fetch: fetchImpl, now });
  let value: StoredForecast | null = null;
  let source: "upstream" | "revalidated" | "stale" = "upstream";
  if (up.kind === "fresh") {
    value = up.value;
  } else if (up.kind === "not-modified" && stored) {
    value = { ...stored, expiresAt: up.expiresAt, lastModified: up.lastModified };
    source = "revalidated";
  } else if (stored) {
    // MET down or refusing: keep serving the last copy, and do not retry MET for a minute.
    value = { ...stored, expiresAt: now + 60_000 };
    source = "stale";
  }
  if (!value) return { ok: false, upstreamStatus: up.kind === "error" ? up.status : null };
  // A stale copy is written back too, with its one-minute backoff, so a MET
  // outage does not turn every request into an upstream call.
  await Promise.all(stores.map((s) => s.put(point.key, value!).catch(() => undefined)));
  return { ok: true, value, source };
}

/** Seconds a downstream cache may keep this copy. */
export function maxAgeSeconds(value: StoredForecast, now: number): number {
  return Math.max(0, Math.floor((value.expiresAt - now) / 1000));
}

export { httpDate };

/** Test hook: forget this isolate's memory copies and in-flight calls. */
export function resetWeatherMemory() {
  memory.clear();
  inflight.clear();
}
