// The ONE door to AeroDataBox.
//
// Every live flight call the site makes goes through getFlightByNumber below —
// the planner's lookup (app/api/flights/lookup/route.ts) and the status check
// (lib/flight-status.ts) both read the same endpoint, "this flight on this
// day", so they share one cached answer instead of each paying for it. No other
// file may call the provider; tests/aerodatabox-budget.test.ts reads the source
// to keep it that way.
//
// What happens to a request, in order:
//   1. A shared cache keyed by flight number + date answers it if the answer is
//      young enough. The same flight on three trips is read once.
//   2. A stand-down flag (set after a 429 or a rejected key) answers it if set.
//   3. The monthly budget (lib/aerodatabox-budget.ts) is asked. Over the guard,
//      or counter unreachable: no call.
//   4. One call, paced to the plan's 1 request a second, no retries.
//   5. The answer is slimmed to the fields the site reads and cached.
//
// It never throws and never invents a flight: the result is either the
// provider's answer (maybe cached) or an honest reason there is none.

import {
  budgetKeys,
  laterCycleEnd,
  MAX_CACHE_HOURS,
  readBudgetConfig,
  releaseCall,
  reserveCall,
  upstashKv,
  type AdbPurpose,
  type Kv,
} from "@/lib/aerodatabox-budget";
import type { FlightCheckPriority } from "@/data/flight-check-schedule";

/* ---- the slice of AeroDataBox's answer the site reads --------------------- */

export type AdbTime = { local?: string; utc?: string };
export type AdbAirport = { iata?: string; icao?: string; name?: string; shortName?: string };
export type AdbEndpoint = { airport?: AdbAirport; scheduledTime?: AdbTime; revisedTime?: AdbTime; terminal?: string; gate?: string };
export type AdbFlight = { number?: string; status?: string; airline?: { name?: string }; departure?: AdbEndpoint; arrival?: AdbEndpoint };

function str(value: unknown): string | undefined {
  return typeof value === "string" && value ? value.slice(0, 120) : undefined;
}

function slimTime(value: unknown): AdbTime | undefined {
  const v = value as AdbTime | undefined;
  const out = { local: str(v?.local), utc: str(v?.utc) };
  return out.local || out.utc ? out : undefined;
}

function slimEndpoint(value: unknown): AdbEndpoint | undefined {
  const v = value as AdbEndpoint | undefined;
  if (!v || typeof v !== "object") return undefined;
  const a = v.airport;
  return {
    airport: a ? { iata: str(a.iata), icao: str(a.icao), name: str(a.name), shortName: str(a.shortName) } : undefined,
    scheduledTime: slimTime(v.scheduledTime),
    revisedTime: slimTime(v.revisedTime),
    terminal: str(v.terminal),
    gate: str(v.gate),
  };
}

/** Only the fields the site reads, so the cache stays small and nothing unexpected is stored. */
export function slimFlights(raw: unknown): AdbFlight[] {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? [raw] : [];
  return list.slice(0, 8).map((item) => {
    const f = item as AdbFlight;
    return {
      number: str(f.number),
      status: str(f.status),
      airline: f.airline?.name ? { name: str(f.airline.name) } : undefined,
      departure: slimEndpoint(f.departure),
      arrival: slimEndpoint(f.arrival),
    };
  });
}

/* ---- result shape --------------------------------------------------------- */

export type AdbUnavailableReason =
  | "unconfigured"
  /** The monthly budget is spent (or the call's share of it is). */
  | "budget"
  /** The counter could not be read, so nothing is called. */
  | "budget-unavailable"
  /** The provider said slow down, or the quota is gone. */
  | "rate-limited"
  /** The key was refused. */
  | "rejected"
  /** The provider could not be reached or answered with an error. */
  | "error";

export type AdbResult =
  | { ok: true; flights: AdbFlight[]; fetchedAt: string; fromCache: boolean }
  | {
      ok: false;
      reason: AdbUnavailableReason;
      /** An older cached answer, for a caller that can use one (a schedule can; a status cannot). */
      stale?: { flights: AdbFlight[]; fetchedAt: string };
      retryAfterSeconds?: number;
    };

export type AdbRequest = {
  flightNumber: string;
  /** YYYY-MM-DD, the flight's local departure date. */
  date: string;
  purpose: AdbPurpose;
  /** Defaults to "normal". A status check on a flight within 6 hours of departure is "high". */
  priority?: FlightCheckPriority;
  /** How old a cached answer may be. Defaults to the lookup cache time. */
  maxAgeMs?: number;
};

export type AdbDeps = {
  fetch: typeof fetch;
  kv: Kv | null;
  now: () => number;
  env: Record<string, string | undefined>;
  sleep: (ms: number) => Promise<void>;
  /** Where the last live call was made, to space them out. Shared by default; tests pass their own. */
  pace?: { lastCallAt: number };
};

const ENDPOINT = "https://aerodatabox.p.rapidapi.com/flights/number";
const HOST = "aerodatabox.p.rapidapi.com";
const CACHE_TTL_FOUND_SECONDS = MAX_CACHE_HOURS * 3600;
const NOT_FOUND_TTL_SECONDS = 6 * 3600;
/** The plan allows one request a second. A little over, so two jobs never land in the same one. */
const MIN_SPACING_MS = 1100;
const CALL_TIMEOUT_MS = 8000;
const sharedPace = { lastCallAt: 0 };
const inFlight = new Map<string, Promise<AdbResult>>();
/** A refusal remembered in this process for a few minutes, so a sweep does not ask Redis the same question per trip. */
const localDenials = new Map<string, number>();
const LOCAL_DENIAL_MS = 5 * 60_000;

export function defaultAdbDeps(): AdbDeps {
  const env = process.env as Record<string, string | undefined>;
  return {
    fetch: (input, init) => fetch(input, init),
    kv: upstashKv(env),
    now: () => Date.now(),
    env,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}

/** Test hook: forget what this process remembers. */
export function resetAdbProcessMemory(): void {
  inFlight.clear();
  localDenials.clear();
  sharedPace.lastCallAt = 0;
}

type CacheEntry = { fetchedAt: string; notFound?: boolean; flights: AdbFlight[] };

function cacheKey(flightNumber: string, date: string): string {
  return `white-glove:adb:flight:${flightNumber}:${date}`;
}

function parseEntry(raw: unknown): CacheEntry | null {
  if (typeof raw !== "string") return null;
  try {
    const entry = JSON.parse(raw) as CacheEntry;
    if (!entry || typeof entry.fetchedAt !== "string" || !Array.isArray(entry.flights)) return null;
    return entry;
  } catch {
    return null;
  }
}

/**
 * One flight on one day, from the cache or — if the budget allows — the
 * provider. Concurrent identical requests in this process share one answer.
 */
export function getFlightByNumber(request: AdbRequest, deps: AdbDeps = defaultAdbDeps()): Promise<AdbResult> {
  const flightNumber = request.flightNumber.toUpperCase().replace(/\s+/g, "");
  const key = `${flightNumber}:${request.date}:${request.purpose}`;
  const existing = inFlight.get(key);
  if (existing) return existing;
  const work = run({ ...request, flightNumber }, deps).finally(() => inFlight.delete(key));
  inFlight.set(key, work);
  return work;
}

async function run(request: AdbRequest & { flightNumber: string }, deps: AdbDeps): Promise<AdbResult> {
  const apiKey = deps.env.AERODATABOX_API_KEY?.trim();
  if (!apiKey) return { ok: false, reason: "unconfigured" };

  const cfg = readBudgetConfig(deps.env);
  const now = deps.now();
  const priority = request.priority ?? "normal";
  const maxAgeMs = request.maxAgeMs ?? cfg.lookupCacheHours * 3600_000;
  const key = cacheKey(request.flightNumber, request.date);
  const denialKey = `${request.purpose}:${priority}`;

  // 1 + 2. Cache and stand-down flag in a single round trip.
  let entry: CacheEntry | null = null;
  let standDown = 0;
  if (deps.kv) {
    try {
      const [cached, flag] = await deps.kv.pipeline([["GET", key], ["GET", budgetKeys.cooldown]]);
      entry = parseEntry(cached);
      standDown = Number(flag) || 0;
    } catch {
      /* no cache is a miss; the budget step below will refuse if the store is down */
    }
  }
  if (entry) {
    const age = now - Date.parse(entry.fetchedAt);
    // "Not found" is only worth remembering for a few hours: the schedule may simply not be published yet.
    const limit = entry.notFound ? Math.min(maxAgeMs, NOT_FOUND_TTL_SECONDS * 1000) : maxAgeMs;
    if (age >= 0 && age <= limit) return { ok: true, flights: entry.flights, fetchedAt: entry.fetchedAt, fromCache: true };
  }
  const stale = entry && !entry.notFound ? { flights: entry.flights, fetchedAt: entry.fetchedAt } : undefined;

  if (standDown > now) return { ok: false, reason: "rate-limited", stale, retryAfterSeconds: Math.ceil((standDown - now) / 1000) };
  const remembered = localDenials.get(denialKey);
  if (remembered && remembered > now) return { ok: false, reason: "budget", stale };

  // 3. The budget.
  const reservation = await reserveCall(deps.kv, cfg, { purpose: request.purpose, priority, now });
  if (!reservation.allowed) {
    if (reservation.reason !== "budget-unavailable") localDenials.set(denialKey, now + LOCAL_DENIAL_MS);
    return { ok: false, reason: reservation.reason === "budget-unavailable" ? "budget-unavailable" : "budget", stale };
  }

  // 4. The call. Paced, one attempt.
  const pace = deps.pace ?? sharedPace;
  const wait = pace.lastCallAt + MIN_SPACING_MS - deps.now();
  if (wait > 0) await deps.sleep(wait);
  pace.lastCallAt = deps.now();

  let response: Response;
  try {
    response = await deps.fetch(`${ENDPOINT}/${encodeURIComponent(request.flightNumber)}/${encodeURIComponent(request.date)}?withAircraftImage=false&withLocation=false`, {
      headers: { "X-RapidAPI-Key": apiKey, "X-RapidAPI-Host": HOST },
      cache: "no-store",
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    });
  } catch {
    // A timeout may still have been counted by the provider, so the reservation stays.
    await setStandDown(deps, now + 5 * 60_000);
    return { ok: false, reason: "error", stale };
  }

  if (response.status === 429) {
    await releaseCall(deps.kv, cfg, { purpose: request.purpose, windows: reservation.windows });
    const text = await response.text().catch(() => "");
    const quotaGone = /month|quota|exceeded|units/i.test(text);
    const header = Number(response.headers.get("retry-after"));
    const until = quotaGone
      ? laterCycleEnd(now, cfg.cycleStartDay)
      : now + (Number.isFinite(header) && header > 0 ? Math.min(header, 24 * 3600) * 1000 : cfg.cooldownMinutes * 60_000);
    await setStandDown(deps, until);
    console.warn(`[aerodatabox] 429 from the provider (${quotaGone ? "quota" : "rate limit"}); standing down until ${new Date(until).toISOString()}.`);
    return { ok: false, reason: "rate-limited", stale, retryAfterSeconds: Math.ceil((until - now) / 1000) };
  }
  if (response.status === 401 || response.status === 403) {
    await releaseCall(deps.kv, cfg, { purpose: request.purpose, windows: reservation.windows });
    await setStandDown(deps, now + 60 * 60_000);
    console.error("[aerodatabox] the key was refused; standing down for an hour.");
    return { ok: false, reason: "rejected", stale };
  }
  if (response.status === 204 || response.status === 404) {
    const fetchedAt = new Date(deps.now()).toISOString();
    await store(deps, key, { fetchedAt, notFound: true, flights: [] }, NOT_FOUND_TTL_SECONDS);
    return { ok: true, flights: [], fetchedAt, fromCache: false };
  }
  if (!response.ok) {
    await setStandDown(deps, now + 5 * 60_000);
    return { ok: false, reason: "error", stale };
  }

  const raw = await response.json().catch(() => null);
  if (raw === null) return { ok: false, reason: "error", stale };
  const flights = slimFlights(raw);
  const fetchedAt = new Date(deps.now()).toISOString();
  await store(deps, key, { fetchedAt, flights }, CACHE_TTL_FOUND_SECONDS);
  return { ok: true, flights, fetchedAt, fromCache: false };
}

async function store(deps: AdbDeps, key: string, entry: CacheEntry, ttlSeconds: number): Promise<void> {
  if (!deps.kv) return;
  await deps.kv.pipeline([["SET", key, JSON.stringify(entry), "EX", ttlSeconds]]).catch(() => undefined);
}

async function setStandDown(deps: AdbDeps, untilMs: number): Promise<void> {
  if (!deps.kv) return;
  const seconds = Math.max(60, Math.ceil((untilMs - deps.now()) / 1000));
  await deps.kv.pipeline([["SET", budgetKeys.cooldown, String(untilMs), "EX", seconds]]).catch(() => undefined);
}
