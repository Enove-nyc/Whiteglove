// The monthly budget for the free AeroDataBox plan.
//
// The plan is RapidAPI "Basic": $0, no card, and two HARD monthly caps — 400
// API units and 1,600 requests. A flight-number call is a Tier 2 operation, so
// it costs 2 units and the units cap is the one that binds (about 200 calls).
// Past a hard cap the provider refuses calls (HTTP 429); it does not bill. So
// the job here is not to avoid a charge but to avoid running dry halfway
// through the month, and to be honest with the traveler when we have.
//
// The mechanism is a counter in Redis, bumped BEFORE each live call with one
// pipelined round trip (INCRBY returns the new total atomically, so two
// requests on two Worker instances cannot both slip under the line). A call
// that would cross the guard is refunded and never made.
//
//   about 70%  -> a warning is logged once (that is the "tell Maneger" signal)
//   above 70%  -> only high-priority calls (a flight within 6 hours, or in the air)
//   about 85%  -> no live calls at all; the last 15% is the reserve
//
// FAILS CLOSED. If the counter cannot be read or written — Redis down, not
// configured — no live call is made. An unmetered call is the one thing this
// file exists to prevent; the cost of failing closed is a traveler seeing
// scheduled times for a few minutes.
//
// Everything is read through an `env` object rather than process.env.X, both so
// tests can pass their own and because these are tuning knobs, not connections
// (tests/connections.test.ts keeps a list of those).

import type { FlightCheckPriority } from "@/data/flight-check-schedule";

export type AdbPurpose = "lookup" | "status";

export type BudgetConfig = {
  monthlyUnits: number;
  monthlyRequests: number;
  unitsPerCall: number;
  /** No live calls once units (or requests) reach this share of the cap. */
  guardFraction: number;
  /** Warn in the log, and drop normal-priority calls, at this share. */
  warnFraction: number;
  /** The share of the cap the planner's flight lookups may use, so they cannot starve status checks. */
  lookupShare: number;
  /** Day of the month the plan's quota renews (RapidAPI renews on the subscription date, not the 1st). */
  cycleStartDay: number;
  /** How long to stand down after a rate-limit answer that does not say it is the monthly quota. */
  cooldownMinutes: number;
  /** How long a lookup stays cached before it is read again. The plan allows seven days at most. */
  lookupCacheHours: number;
};

export const BUDGET_DEFAULTS: BudgetConfig = {
  monthlyUnits: 400,
  monthlyRequests: 1600,
  unitsPerCall: 2,
  guardFraction: 0.85,
  warnFraction: 0.7,
  lookupShare: 0.35,
  cycleStartDay: 1,
  cooldownMinutes: 15,
  lookupCacheHours: 24,
};

/** The longest anything from the free plan may be kept. */
export const MAX_CACHE_HOURS = 24 * 7;

type Env = Record<string, string | undefined>;

function num(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * The budget, from the environment, with safe defaults. A bad value falls back
 * to the default rather than throwing, and nothing can be set past 95% — the
 * guard is meant to leave a reserve, and a typo of 1.85 should not remove it.
 */
export function readBudgetConfig(env: Env): BudgetConfig {
  const d = BUDGET_DEFAULTS;
  const guardFraction = num(env.AERODATABOX_GUARD_FRACTION, d.guardFraction, 0.1, 0.95);
  return {
    monthlyUnits: Math.floor(num(env.AERODATABOX_MONTHLY_UNITS, d.monthlyUnits, 1, 10_000_000)),
    monthlyRequests: Math.floor(num(env.AERODATABOX_MONTHLY_REQUESTS, d.monthlyRequests, 1, 10_000_000)),
    unitsPerCall: Math.floor(num(env.AERODATABOX_UNITS_PER_CALL, d.unitsPerCall, 1, 100)),
    guardFraction,
    warnFraction: Math.min(num(env.AERODATABOX_WARN_FRACTION, d.warnFraction, 0.05, 0.9), guardFraction),
    lookupShare: num(env.AERODATABOX_LOOKUP_SHARE, d.lookupShare, 0, 1),
    cycleStartDay: Math.floor(num(env.AERODATABOX_CYCLE_START_DAY, d.cycleStartDay, 1, 28)),
    cooldownMinutes: num(env.AERODATABOX_COOLDOWN_MINUTES, d.cooldownMinutes, 1, 24 * 60),
    lookupCacheHours: Math.floor(num(env.AERODATABOX_LOOKUP_CACHE_HOURS, d.lookupCacheHours, 1, MAX_CACHE_HOURS)),
  };
}

export type BudgetLimits = {
  guardUnits: number;
  guardRequests: number;
  warnUnits: number;
  warnRequests: number;
  lookupUnits: number;
};

export function budgetLimits(cfg: BudgetConfig): BudgetLimits {
  return {
    guardUnits: Math.floor(cfg.monthlyUnits * cfg.guardFraction),
    guardRequests: Math.floor(cfg.monthlyRequests * cfg.guardFraction),
    warnUnits: Math.floor(cfg.monthlyUnits * cfg.warnFraction),
    warnRequests: Math.floor(cfg.monthlyRequests * cfg.warnFraction),
    lookupUnits: Math.floor(cfg.monthlyUnits * cfg.lookupShare),
  };
}

/* ---- the billing cycle ---------------------------------------------------- */

/** "2026-12" style key for the cycle `now` falls in. Cycles start on `startDay` (UTC). */
export function cycleKey(now: number, startDay: number): string {
  const d = new Date(now);
  let year = d.getUTCFullYear();
  let month = d.getUTCMonth();
  if (d.getUTCDate() < startDay) {
    month -= 1;
    if (month < 0) {
      month = 11;
      year -= 1;
    }
  }
  return `${year}-${String(month + 1).padStart(2, "0")}`;
}

/** Epoch ms when the current cycle ends and the quota renews. */
export function cycleEnd(now: number, startDay: number): number {
  const d = new Date(now);
  let year = d.getUTCFullYear();
  let month = d.getUTCMonth();
  if (d.getUTCDate() >= startDay) month += 1;
  if (month > 11) {
    month = 0;
    year += 1;
  }
  return Date.UTC(year, month, startDay);
}

/* ---- the store ------------------------------------------------------------ */

/** The few Redis commands this needs, run as one pipelined round trip. Throws on any failure. */
export type Kv = {
  pipeline(commands: Array<Array<string | number>>): Promise<unknown[]>;
};

/** Upstash over REST, or null when it is not configured. */
export function upstashKv(env: Env, fetchImpl: typeof fetch = fetch): Kv | null {
  const url = env.UPSTASH_REDIS_REST_URL?.trim();
  const token = env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) return null;
  const base = url.replace(/\/$/, "");
  return {
    async pipeline(commands) {
      const res = await fetchImpl(`${base}/pipeline`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(commands),
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`upstash pipeline answered ${res.status}`);
      const rows = (await res.json()) as Array<{ result?: unknown; error?: string }>;
      if (!Array.isArray(rows)) throw new Error("upstash pipeline answered with something unexpected");
      return rows.map((row) => {
        if (row?.error) throw new Error(`upstash: ${row.error}`);
        return row?.result ?? null;
      });
    },
  };
}

const PREFIX = "white-glove:adb:";
const COUNTER_TTL_SECONDS = 45 * 24 * 3600;

export const budgetKeys = {
  units: (cycle: string) => `${PREFIX}usage:${cycle}:units`,
  requests: (cycle: string) => `${PREFIX}usage:${cycle}:requests`,
  lookupUnits: (cycle: string) => `${PREFIX}usage:${cycle}:lookup-units`,
  guardLogged: (cycle: string) => `${PREFIX}usage:${cycle}:guard-logged`,
  cooldown: `${PREFIX}cooldown`,
};

/* ---- the decision --------------------------------------------------------- */

export type DenyReason = "budget" | "budget-priority" | "budget-lookup";

/**
 * Whether a call may go ahead, given the counters AFTER this call was added.
 * Pure, so the cutoffs can be tested exactly.
 */
export function decideReservation(
  after: { units: number; requests: number; lookupUnits: number },
  cfg: BudgetConfig,
  purpose: AdbPurpose,
  priority: FlightCheckPriority,
): { allowed: true } | { allowed: false; reason: DenyReason } {
  const limits = budgetLimits(cfg);
  if (after.units > limits.guardUnits || after.requests > limits.guardRequests) return { allowed: false, reason: "budget" };
  if (purpose === "lookup" && after.lookupUnits > limits.lookupUnits) return { allowed: false, reason: "budget-lookup" };
  if (purpose === "status" && priority === "normal" && (after.units > limits.warnUnits || after.requests > limits.warnRequests)) {
    return { allowed: false, reason: "budget-priority" };
  }
  return { allowed: true };
}

export type Reservation =
  | { allowed: true; cycle: string; units: number; requests: number }
  | { allowed: false; reason: DenyReason | "budget-unavailable"; cycle: string };

function asNumber(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** Counts a call before it is made. A refusal has already been refunded. */
export async function reserveCall(
  kv: Kv | null,
  cfg: BudgetConfig,
  options: { purpose: AdbPurpose; priority: FlightCheckPriority; now: number; log?: (message: string) => void },
): Promise<Reservation> {
  const cycle = cycleKey(options.now, cfg.cycleStartDay);
  const log = options.log ?? ((message: string) => console.warn(message));
  if (!kv) return { allowed: false, reason: "budget-unavailable", cycle };

  const cost = cfg.unitsPerCall;
  const lookupCost = options.purpose === "lookup" ? cost : 0;
  const keys = [budgetKeys.units(cycle), budgetKeys.requests(cycle), budgetKeys.lookupUnits(cycle)];
  let rows: unknown[];
  try {
    rows = await kv.pipeline([
      ["INCRBY", keys[0], cost],
      ["INCRBY", keys[1], 1],
      ["INCRBY", keys[2], lookupCost],
      ["EXPIRE", keys[0], COUNTER_TTL_SECONDS],
      ["EXPIRE", keys[1], COUNTER_TTL_SECONDS],
      ["EXPIRE", keys[2], COUNTER_TTL_SECONDS],
    ]);
  } catch (error) {
    console.error("[aerodatabox-budget] counter unavailable, making no live call:", error instanceof Error ? error.message : error);
    return { allowed: false, reason: "budget-unavailable", cycle };
  }
  const after = { units: asNumber(rows[0]), requests: asNumber(rows[1]), lookupUnits: asNumber(rows[2]) };
  const verdict = decideReservation(after, cfg, options.purpose, options.priority);

  if (!verdict.allowed) {
    await kv
      .pipeline([
        ["DECRBY", keys[0], cost],
        ["DECRBY", keys[1], 1],
        ["DECRBY", keys[2], lookupCost],
      ])
      .catch(() => undefined);
    if (verdict.reason === "budget") await logGuardOnce(kv, cfg, cycle, after, log);
    return { allowed: false, reason: verdict.reason, cycle };
  }

  // INCRBY is atomic, so exactly one call sees the counter step across the line.
  const limits = budgetLimits(cfg);
  const before = { units: after.units - cost, requests: after.requests - 1 };
  if ((before.units < limits.warnUnits && after.units >= limits.warnUnits) || (before.requests < limits.warnRequests && after.requests >= limits.warnRequests)) {
    log(
      `[aerodatabox-budget] WARNING: ${after.units}/${cfg.monthlyUnits} units and ${after.requests}/${cfg.monthlyRequests} requests of the free AeroDataBox plan are used this cycle (${cycle}). ` +
        `Past ${Math.round(cfg.warnFraction * 100)}% only flights within 6 hours of departure are checked live; live calls stop at ${Math.round(cfg.guardFraction * 100)}%. Tell Maneger.`,
    );
  }
  return { allowed: true, cycle, units: after.units, requests: after.requests };
}

async function logGuardOnce(kv: Kv, cfg: BudgetConfig, cycle: string, after: { units: number; requests: number }, log: (m: string) => void): Promise<void> {
  try {
    const [set] = await kv.pipeline([["SET", budgetKeys.guardLogged(cycle), "1", "NX", "EX", COUNTER_TTL_SECONDS]]);
    if (set === "OK") {
      log(
        `[aerodatabox-budget] GUARD REACHED: ${Math.round(cfg.guardFraction * 100)}% of the free AeroDataBox quota is used for cycle ${cycle} (${Math.max(0, after.units - cfg.unitsPerCall)}/${cfg.monthlyUnits} units). ` +
          "Live flight status is off until the quota renews; travelers see scheduled times labeled \"live status unavailable\". Tell Maneger.",
      );
    }
  } catch {
    /* a log line that cannot be deduplicated is not worth a failure */
  }
}

/** Gives a reservation back — for an answer that was refused, so the provider did not count it. */
export async function releaseCall(kv: Kv | null, cfg: BudgetConfig, options: { purpose: AdbPurpose; cycle: string }): Promise<void> {
  if (!kv) return;
  const cost = cfg.unitsPerCall;
  await kv
    .pipeline([
      ["DECRBY", budgetKeys.units(options.cycle), cost],
      ["DECRBY", budgetKeys.requests(options.cycle), 1],
      ["DECRBY", budgetKeys.lookupUnits(options.cycle), options.purpose === "lookup" ? cost : 0],
    ])
    .catch(() => undefined);
}

/* ---- reading usage -------------------------------------------------------- */

export type BudgetUsage = {
  cycle: string;
  renewsAt: string;
  units: number;
  requests: number;
  lookupUnits: number;
  monthlyUnits: number;
  monthlyRequests: number;
  guardUnits: number;
  fractionUsed: number;
  state: "ok" | "warn" | "guard" | "unavailable";
};

export async function readBudgetUsage(kv: Kv | null, cfg: BudgetConfig, now: number): Promise<BudgetUsage> {
  const cycle = cycleKey(now, cfg.cycleStartDay);
  const limits = budgetLimits(cfg);
  const base = {
    cycle,
    renewsAt: new Date(cycleEnd(now, cfg.cycleStartDay)).toISOString(),
    monthlyUnits: cfg.monthlyUnits,
    monthlyRequests: cfg.monthlyRequests,
    guardUnits: limits.guardUnits,
  };
  if (!kv) return { ...base, units: 0, requests: 0, lookupUnits: 0, fractionUsed: 0, state: "unavailable" };
  try {
    const rows = await kv.pipeline([["GET", budgetKeys.units(cycle)], ["GET", budgetKeys.requests(cycle)], ["GET", budgetKeys.lookupUnits(cycle)]]);
    const units = asNumber(rows[0]);
    const requests = asNumber(rows[1]);
    const lookupUnits = asNumber(rows[2]);
    const fractionUsed = Math.max(units / cfg.monthlyUnits, requests / cfg.monthlyRequests);
    const state = units >= limits.guardUnits || requests >= limits.guardRequests ? "guard" : units >= limits.warnUnits || requests >= limits.warnRequests ? "warn" : "ok";
    return { ...base, units, requests, lookupUnits, fractionUsed: Math.round(fractionUsed * 1000) / 1000, state };
  } catch {
    return { ...base, units: 0, requests: 0, lookupUnits: 0, fractionUsed: 0, state: "unavailable" };
  }
}
