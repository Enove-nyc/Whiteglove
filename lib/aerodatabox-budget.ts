/**
 * Shared AeroDataBox (RapidAPI) budget guard, sparse recheck ladder, and
 * cross-caller flight cache.
 *
 * Shared by:
 *  1. Planner flight lookup (app/api/flights/lookup/route.ts)
 *  2. Existing flight status reader (lib/flight-status.ts)
 *  3. Pro live flight-change alerts (lib/pro-flight-alerts.ts)
 *
 * Key resolution: uses the existing grandfathered AERODATABOX_API_KEY binding
 * first (600 units/month), falling back to WGI_CONFIG.PRO_AERODATABOX_API_KEY
 * only when set.
 *
 * Budget policy:
 *  - Default quota: 600 units/month (Tier 2 status/lookup call = 2 units)
 *  - Warn at 70% (420 units)
 *  - Stop at 85% (510 units)
 *  - Fail closed on Redis/storage errors
 */

import { getWgiSetting } from "@/lib/wgi-config";

type EnvMap = Record<string, string | undefined>;

export const AERODATABOX_ATTRIBUTION = "Flight data: AeroDataBox";
export const AERODATABOX_MONTHLY_QUOTA = 600;
export const AERODATABOX_UNITS_PER_CALL = 2;
export const AERODATABOX_WARN_RATIO = 0.7;
export const AERODATABOX_STOP_RATIO = 0.85;

export type AdbAirport = { iata?: string; icao?: string; name?: string; shortName?: string };
export type AdbTime = { local?: string };
export type AdbEndpoint = {
  airport?: AdbAirport;
  scheduledTime?: AdbTime;
  revisedTime?: AdbTime;
  terminal?: string;
  gate?: string;
};
export type AdbFlightRecord = {
  number?: string;
  status?: string;
  airline?: { name?: string };
  departure?: AdbEndpoint;
  arrival?: AdbEndpoint;
};

type CachedEntry = { flights: AdbFlightRecord[]; expiresAt: number };
const memoryBudget = new Map<string, number>();
const memoryCache = new Map<string, CachedEntry>();

/** Uses existing production AERODATABOX_API_KEY binding first, falling back to WGI_CONFIG.PRO_AERODATABOX_API_KEY. */
export function aeroDataBoxApiKey(env?: EnvMap): string {
  const source = env ?? process.env;
  const primary = source.AERODATABOX_API_KEY?.trim();
  if (primary) return primary;
  return getWgiSetting("PRO_AERODATABOX_API_KEY", env)?.trim() ?? "";
}

export function aeroDataBoxMonthlyQuota(env?: EnvMap): number {
  const raw = Number(getWgiSetting("PRO_AERODATABOX_MONTHLY_BUDGET", env));
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : AERODATABOX_MONTHLY_QUOTA;
}

/**
 * Sparse alerts recheck ladder (~11 calls = 22 units per tracked flight):
 *  - > 24h before departure: null (do not poll)
 *  - 24h to 6h before departure: every 6h
 *  - 6h to 2h before departure: every 60 min
 *  - 2h to departure: every 30 min
 *  - At or after departure: null (stop at departure)
 */
export function sparseFlightRecheckMs(departureMs: number, nowMs: number): number | null {
  const untilMs = departureMs - nowMs;
  if (!Number.isFinite(untilMs) || untilMs <= 0) return null;
  if (untilMs > 24 * 3600_000) return null;
  if (untilMs > 6 * 3600_000) return 6 * 3600_000;
  if (untilMs > 2 * 3600_000) return 60 * 60_000;
  return 30 * 60_000;
}

function monthKey(now = new Date()): string {
  return now.toISOString().slice(0, 7);
}

function upstashConfig(env?: EnvMap): { url: string; token: string } | null {
  const source = env ?? process.env;
  const url = source.UPSTASH_REDIS_REST_URL?.trim();
  const token = source.UPSTASH_REDIS_REST_TOKEN?.trim();
  return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}

export type BudgetClaimResult = {
  allowed: boolean;
  warning: boolean;
  used: number;
  limit: number;
  warnAt: number;
  stopAt: number;
  reason?: "budget-exhausted" | "storage-error";
};

/**
 * Claim AeroDataBox units from the shared monthly quota.
 * Warns at 70%, stops at 85%, and fails closed on storage error.
 */
export async function claimAeroDataBoxUnits(
  units = AERODATABOX_UNITS_PER_CALL,
  options?: { env?: EnvMap; now?: Date; fetchImpl?: typeof fetch; onWarn?: (msg: string) => void },
): Promise<BudgetClaimResult> {
  const limit = aeroDataBoxMonthlyQuota(options?.env);
  const warnAt = Math.floor(limit * AERODATABOX_WARN_RATIO);
  const stopAt = Math.floor(limit * AERODATABOX_STOP_RATIO);
  const ym = monthKey(options?.now);
  const redisKey = `white-glove:adb:budget:${ym}`;
  const cfg = upstashConfig(options?.env);

  if (cfg) {
    const doFetch = options?.fetchImpl ?? fetch;
    try {
      const readRes = await doFetch(`${cfg.url}/get/${encodeURIComponent(redisKey)}`, {
        headers: { Authorization: `Bearer ${cfg.token}` },
        signal: AbortSignal.timeout(4000),
      });
      if (!readRes.ok) {
        return { allowed: false, warning: false, used: stopAt, limit, warnAt, stopAt, reason: "storage-error" };
      }
      const readBody = (await readRes.json()) as { result?: string | number | null };
      const current = Number(readBody.result ?? 0);
      if (!Number.isFinite(current)) {
        return { allowed: false, warning: false, used: stopAt, limit, warnAt, stopAt, reason: "storage-error" };
      }
      if (current + units > stopAt) {
        return { allowed: false, warning: true, used: current, limit, warnAt, stopAt, reason: "budget-exhausted" };
      }
      const incRes = await doFetch(`${cfg.url}/pipeline`, {
        method: "POST",
        headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
        body: JSON.stringify([
          ["INCRBY", redisKey, units],
          ["EXPIRE", redisKey, 40 * 86400],
        ]),
        signal: AbortSignal.timeout(4000),
      });
      if (!incRes.ok) {
        return { allowed: false, warning: false, used: current, limit, warnAt, stopAt, reason: "storage-error" };
      }
      const rows = (await incRes.json()) as { result?: unknown }[];
      const used = Number(rows[0]?.result ?? current + units);
      if (used > stopAt) {
        return { allowed: false, warning: true, used, limit, warnAt, stopAt, reason: "budget-exhausted" };
      }
      const warning = used >= warnAt;
      if (warning) {
        const msg = `[aerodatabox] Monthly budget at ${used}/${limit} units (>=70% warning; hard stop at ${stopAt}).`;
        (options?.onWarn ?? console.warn)(msg);
      }
      return { allowed: true, warning, used, limit, warnAt, stopAt };
    } catch {
      // Fail closed on any Redis/network error.
      return { allowed: false, warning: false, used: stopAt, limit, warnAt, stopAt, reason: "storage-error" };
    }
  }

  const current = memoryBudget.get(ym) ?? 0;
  if (current + units > stopAt) {
    return { allowed: false, warning: true, used: current, limit, warnAt, stopAt, reason: "budget-exhausted" };
  }
  const used = current + units;
  memoryBudget.set(ym, used);
  const warning = used >= warnAt;
  if (warning) {
    const msg = `[aerodatabox] Monthly budget at ${used}/${limit} units (>=70% warning; hard stop at ${stopAt}).`;
    (options?.onWarn ?? console.warn)(msg);
  }
  return { allowed: true, warning, used, limit, warnAt, stopAt };
}

function normalizeFlightKey(flightNumber: string, date: string): string {
  return `${flightNumber.trim().toUpperCase().replace(/\s+/g, "")}@${date.trim()}`;
}

async function readSharedCache(
  cacheKey: string,
  nowMs: number,
  options?: { env?: EnvMap; fetchImpl?: typeof fetch },
): Promise<AdbFlightRecord[] | null> {
  const cfg = upstashConfig(options?.env);
  if (cfg) {
    try {
      const doFetch = options?.fetchImpl ?? fetch;
      const res = await doFetch(`${cfg.url}/get/${encodeURIComponent("white-glove:adb:flight:" + cacheKey)}`, {
        headers: { Authorization: `Bearer ${cfg.token}` },
        signal: AbortSignal.timeout(3000),
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { result?: string | null };
      if (!body.result) return null;
      const parsed = JSON.parse(body.result) as unknown;
      return Array.isArray(parsed) ? (parsed as AdbFlightRecord[]) : null;
    } catch {
      return null;
    }
  }
  const hit = memoryCache.get(cacheKey);
  if (hit && hit.expiresAt > nowMs) return hit.flights;
  if (hit) memoryCache.delete(cacheKey);
  return null;
}

async function writeSharedCache(
  cacheKey: string,
  flights: AdbFlightRecord[],
  ttlSeconds: number,
  nowMs: number,
  options?: { env?: EnvMap; fetchImpl?: typeof fetch },
): Promise<void> {
  const cfg = upstashConfig(options?.env);
  if (cfg) {
    try {
      const doFetch = options?.fetchImpl ?? fetch;
      await doFetch(`${cfg.url}/pipeline`, {
        method: "POST",
        headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
        body: JSON.stringify([["SET", "white-glove:adb:flight:" + cacheKey, JSON.stringify(flights), "EX", ttlSeconds]]),
        signal: AbortSignal.timeout(3000),
      });
    } catch {
      // Cache write failure is non-fatal.
    }
    return;
  }
  memoryCache.set(cacheKey, { flights, expiresAt: nowMs + ttlSeconds * 1000 });
}

export type SharedAdbFetchResult =
  | {
      ok: true;
      flights: AdbFlightRecord[];
      cached: boolean;
      warning: boolean;
      attribution: typeof AERODATABOX_ATTRIBUTION;
    }
  | {
      ok: false;
      reason: "unconfigured" | "budget-exhausted" | "storage-error" | "not-found" | "auth-error" | "rate-limited" | "upstream-error";
      status?: number;
    };

/**
 * Shared AeroDataBox lookup for planner lookup, flight-status sweep, and Pro alerts.
 * Checks shared cache first (0 units on hit); on miss, claims 2 units from the
 * shared 600-unit monthly budget and caches the result.
 */
export async function fetchSharedAeroDataBoxFlight(
  flightNumber: string,
  date: string,
  options?: {
    env?: EnvMap;
    fetchImpl?: typeof fetch;
    now?: Date;
    ttlSeconds?: number;
    onWarn?: (msg: string) => void;
  },
): Promise<SharedAdbFetchResult> {
  const key = aeroDataBoxApiKey(options?.env);
  if (!key) return { ok: false, reason: "unconfigured" };

  const now = options?.now ?? new Date();
  const nowMs = now.getTime();
  const cacheKey = normalizeFlightKey(flightNumber, date);

  const cached = await readSharedCache(cacheKey, nowMs, options);
  if (cached) {
    return { ok: true, flights: cached, cached: true, warning: false, attribution: AERODATABOX_ATTRIBUTION };
  }

  const budget = await claimAeroDataBoxUnits(AERODATABOX_UNITS_PER_CALL, {
    env: options?.env,
    now,
    fetchImpl: options?.fetchImpl,
    onWarn: options?.onWarn,
  });
  if (!budget.allowed) {
    return { ok: false, reason: budget.reason === "storage-error" ? "storage-error" : "budget-exhausted" };
  }

  const doFetch = options?.fetchImpl ?? fetch;
  try {
    const res = await doFetch(
      `https://aerodatabox.p.rapidapi.com/flights/number/${encodeURIComponent(flightNumber)}/${encodeURIComponent(date)}?withAircraftImage=false&withLocation=false`,
      {
        headers: {
          "X-RapidAPI-Key": key,
          "X-RapidAPI-Host": "aerodatabox.p.rapidapi.com",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      },
    );
    if (res.status === 204 || res.status === 404) return { ok: false, reason: "not-found", status: res.status };
    if (res.status === 401 || res.status === 403) return { ok: false, reason: "auth-error", status: res.status };
    if (res.status === 429) return { ok: false, reason: "rate-limited", status: res.status };
    if (!res.ok) return { ok: false, reason: "upstream-error", status: res.status };

    const raw = (await res.json().catch(() => null)) as AdbFlightRecord[] | AdbFlightRecord | null;
    const flights = Array.isArray(raw) ? raw : raw ? [raw] : [];
    if (flights.length === 0) return { ok: false, reason: "not-found", status: 404 };

    const ttlSeconds = Math.max(300, Math.min(21600, options?.ttlSeconds ?? 1800));
    await writeSharedCache(cacheKey, flights, ttlSeconds, nowMs, options);

    return { ok: true, flights, cached: false, warning: budget.warning, attribution: AERODATABOX_ATTRIBUTION };
  } catch {
    return { ok: false, reason: "upstream-error" };
  }
}

/** Tests only. */
export function resetAeroDataBoxMemory(): void {
  memoryBudget.clear();
  memoryCache.clear();
}
