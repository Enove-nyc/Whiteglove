import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, it } from "node:test";
import { simulateLiveCheckTimes, flightCheckPlan, estimateFlightInstants, FLIGHT_CHECK_LADDER } from "@/data/flight-check-schedule";
import { flightStatusView } from "@/data/flight-status-view";
import {
  BUDGET_DEFAULTS,
  budgetKeys,
  budgetLimits,
  cycleEnd,
  cycleKey,
  cycleWindows,
  laterCycleEnd,
  decideReservation,
  readBudgetConfig,
  readBudgetUsage,
  reserveCall,
  type Kv,
} from "@/lib/aerodatabox-budget";
import { getFlightByNumber, resetAdbProcessMemory, slimFlights, type AdbDeps } from "@/lib/aerodatabox";
import { readFlightStatus } from "@/lib/flight-status";

/* ---- fakes ----------------------------------------------------------------
 * A Redis that does what the budget needs and nothing more, and a provider that
 * counts the calls it receives. Nothing here touches the network, and no real
 * key exists in this file.
 */

function fakeKv(options: { failAfter?: number } = {}): Kv & { data: Map<string, string>; commands: number } {
  const data = new Map<string, string>();
  let commands = 0;
  const kv = {
    data,
    get commands() {
      return commands;
    },
    async pipeline(cmds: Array<Array<string | number>>) {
      commands += 1;
      if (options.failAfter !== undefined && commands > options.failAfter) throw new Error("redis is down");
      return cmds.map(([op, key, a, b, c]) => {
        const k = String(key);
        switch (String(op).toUpperCase()) {
          case "GET":
            return data.get(k) ?? null;
          case "INCRBY": {
            const n = Number(data.get(k) ?? 0) + Number(a);
            data.set(k, String(n));
            return n;
          }
          case "DECRBY": {
            const n = Number(data.get(k) ?? 0) - Number(a);
            data.set(k, String(n));
            return n;
          }
          case "EXPIRE":
            return 1;
          case "SET": {
            const nx = String(b).toUpperCase() === "NX";
            if (nx && data.has(k)) return null;
            data.set(k, String(a));
            return "OK";
          }
          default:
            throw new Error(`fake kv: unsupported ${op}`);
        }
      });
    },
  };
  return kv;
}

const T0 = Date.parse("2026-12-10T12:00:00Z");

const LHR_FLIGHT = {
  number: "BA 178",
  status: "Expected",
  airline: { name: "British Airways" },
  departure: { airport: { iata: "JFK" }, scheduledTime: { local: "2026-12-10 19:00-05:00", utc: "2026-12-11 00:00Z" }, terminal: "7", gate: "B22" },
  arrival: { airport: { iata: "LHR" }, scheduledTime: { local: "2026-12-11 07:05+00:00" }, terminal: "5" },
  extraFieldWeNeverStore: { huge: "x".repeat(500) },
};

function provider(responder: (url: string, call: number) => Response | Promise<Response>) {
  const calls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    return responder(String(input), calls.length);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const ok = (body: unknown = [LHR_FLIGHT]) => new Response(JSON.stringify(body), { status: 200 });

function deps(options: { kv?: Kv | null; fetchImpl: typeof fetch; now?: () => number; env?: Record<string, string | undefined> }): AdbDeps & { slept: number[] } {
  const slept: number[] = [];
  return {
    fetch: options.fetchImpl,
    kv: options.kv === undefined ? fakeKv() : options.kv,
    now: options.now ?? (() => T0),
    env: { AERODATABOX_API_KEY: "test-key", ...(options.env ?? {}) },
    sleep: async (ms) => {
      slept.push(ms);
    },
    pace: { lastCallAt: 0 },
    slept,
  };
}

beforeEach(() => resetAdbProcessMemory());

/* ---- configuration -------------------------------------------------------- */

describe("the budget configuration", () => {
  it("defaults to the grandfathered Basic plan: 600 units, 1,600 requests, start day 27, guard at 85%, warning at 70%", () => {
    const cfg = readBudgetConfig({});
    assert.deepEqual(cfg, BUDGET_DEFAULTS);
    assert.equal(cfg.monthlyUnits, 600);
    assert.equal(cfg.monthlyRequests, 1600);
    assert.equal(cfg.cycleStartDay, 27);
    assert.deepEqual(budgetLimits(cfg), { guardUnits: 510, guardRequests: 1360, warnUnits: 420, warnRequests: 1120, lookupUnits: 210 });
  });

  it("reads overrides from the environment", () => {
    const cfg = readBudgetConfig({ AERODATABOX_MONTHLY_UNITS: "5000", AERODATABOX_GUARD_FRACTION: "0.9", AERODATABOX_CYCLE_START_DAY: "17" });
    assert.equal(cfg.monthlyUnits, 5000);
    assert.equal(cfg.guardFraction, 0.9);
    assert.equal(cfg.cycleStartDay, 17);
  });

  it("falls back to the default on nonsense, and never lets the guard be removed", () => {
    assert.equal(readBudgetConfig({ AERODATABOX_MONTHLY_UNITS: "lots" }).monthlyUnits, 600);
    assert.equal(readBudgetConfig({ AERODATABOX_MONTHLY_UNITS: "" }).monthlyUnits, 600);
    assert.equal(readBudgetConfig({ AERODATABOX_GUARD_FRACTION: "1.85" }).guardFraction, 0.95);
    assert.equal(readBudgetConfig({ AERODATABOX_GUARD_FRACTION: "0.5", AERODATABOX_WARN_FRACTION: "0.9" }).warnFraction, 0.5);
    assert.equal(readBudgetConfig({ AERODATABOX_LOOKUP_CACHE_HOURS: "9999" }).lookupCacheHours, 168, "the plan allows seven days at most");
    assert.equal(readBudgetConfig({ AERODATABOX_CYCLE_START_DAY: "31" }).cycleStartDay, 28);
  });

  it("counts a billing cycle from its start day, not always the 1st", () => {
    assert.equal(cycleKey(Date.parse("2026-12-07T00:00:00Z"), 1), "2026-12");
    assert.equal(cycleKey(Date.parse("2026-12-07T00:00:00Z"), 15), "2026-11");
    assert.equal(cycleKey(Date.parse("2027-01-03T00:00:00Z"), 15), "2026-12");
    assert.equal(new Date(cycleEnd(Date.parse("2026-12-07T00:00:00Z"), 1)).toISOString(), "2027-01-01T00:00:00.000Z");
    assert.equal(new Date(cycleEnd(Date.parse("2026-12-07T00:00:00Z"), 15)).toISOString(), "2026-12-15T00:00:00.000Z");
    assert.equal(new Date(cycleEnd(Date.parse("2026-12-20T00:00:00Z"), 15)).toISOString(), "2027-01-15T00:00:00.000Z");
  });

  it("by default counts both the 27th-based cycle and the calendar month", () => {
    const mid = Date.parse("2026-12-10T12:00:00Z");
    assert.deepEqual(cycleWindows(mid, 27), [
      { startDay: 27, cycle: "2026-11" },
      { startDay: 1, cycle: "2026-12" },
    ]);
    const late = Date.parse("2026-12-28T12:00:00Z");
    assert.deepEqual(cycleWindows(late, 27), [
      { startDay: 27, cycle: "2026-12" },
      { startDay: 1, cycle: "2026-12" },
    ]);
    assert.equal(cycleWindows(mid, 1).length, 1, "a start day of the 1st does not keep a second counter");
    assert.equal(new Date(laterCycleEnd(mid, 27)).toISOString(), "2027-01-01T00:00:00.000Z", "on the 10th the later end is 1 January, not 27 December");
    assert.equal(new Date(laterCycleEnd(late, 27)).toISOString(), "2027-01-27T00:00:00.000Z");
  });
});

/* ---- the counter and the cutoff ------------------------------------------- */

describe("the counter and the cutoff", () => {
  const cfg = readBudgetConfig({});

  it("stops live calls above 85% of the cap, and only there", () => {
    assert.deepEqual(decideReservation({ units: 510, requests: 255, lookupUnits: 0 }, cfg, "status", "high"), { allowed: true });
    assert.deepEqual(decideReservation({ units: 512, requests: 256, lookupUnits: 0 }, cfg, "status", "high"), { allowed: false, reason: "budget" });
    assert.deepEqual(decideReservation({ units: 10, requests: 1361, lookupUnits: 0 }, cfg, "status", "high"), { allowed: false, reason: "budget" }, "the request cap guards too");
  });

  it("past 70% only high-priority status checks go through; normal ones wait", () => {
    assert.deepEqual(decideReservation({ units: 420, requests: 210, lookupUnits: 0 }, cfg, "status", "normal"), { allowed: true });
    assert.deepEqual(decideReservation({ units: 422, requests: 211, lookupUnits: 0 }, cfg, "status", "normal"), { allowed: false, reason: "budget-priority" });
    assert.deepEqual(decideReservation({ units: 422, requests: 211, lookupUnits: 0 }, cfg, "status", "high"), { allowed: true });
  });

  it("keeps planner lookups to their share so they cannot starve status checks", () => {
    assert.deepEqual(decideReservation({ units: 210, requests: 105, lookupUnits: 210 }, cfg, "lookup", "normal"), { allowed: true });
    assert.deepEqual(decideReservation({ units: 212, requests: 106, lookupUnits: 212 }, cfg, "lookup", "normal"), { allowed: false, reason: "budget-lookup" });
  });

  it("allows exactly 255 calls a month by default, and the 256th never leaves the building", async () => {
    const kv = fakeKv();
    const logs: string[] = [];
    let allowed = 0;
    for (let i = 0; i < 260; i += 1) {
      const r = await reserveCall(kv, cfg, { purpose: "status", priority: "high", now: T0, log: (m) => logs.push(m) });
      if (r.allowed) allowed += 1;
    }
    assert.equal(allowed, 255);
    // 10 December sits in the 27 Nov–26 Dec window and the December calendar month.
    assert.equal(kv.data.get(budgetKeys.units("2026-11", 27)), "510", "refused calls are refunded, so the 27th-based counter rests at the guard");
    assert.equal(kv.data.get(budgetKeys.units("2026-12", 1)), "510", "the calendar-month counter is kept in step");
    assert.equal(kv.data.get(budgetKeys.requests("2026-11", 27)), "255");
  });

  it("holds under concurrency: 400 simultaneous callers still get exactly 255 through", async () => {
    const kv = fakeKv();
    const results = await Promise.all(Array.from({ length: 400 }, () => reserveCall(kv, cfg, { purpose: "status", priority: "high", now: T0, log: () => undefined })));
    assert.equal(results.filter((r) => r.allowed).length, 255);
  });

  it("logs one warning when use crosses 70%, and a guard notice when the cap is reached", async () => {
    const kv = fakeKv();
    const logs: string[] = [];
    for (let i = 0; i < 260; i += 1) await reserveCall(kv, cfg, { purpose: "status", priority: "high", now: T0, log: (m) => logs.push(m) });
    const warnings = logs.filter((m) => m.includes("WARNING"));
    const guards = logs.filter((m) => m.includes("GUARD REACHED"));
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /420\/600 units/);
    assert.match(warnings[0], /Tell Maneger/);
    assert.ok(guards.length >= 1 && guards.length <= 2, `got ${guards.length} guard notices`);
  });

  it("starts the count over once both windows have renewed", async () => {
    const kv = fakeKv();
    for (let i = 0; i < 260; i += 1) await reserveCall(kv, cfg, { purpose: "status", priority: "high", now: T0, log: () => undefined });
    const midJanuary = await reserveCall(kv, cfg, { purpose: "status", priority: "high", now: Date.parse("2027-01-02T00:00:00Z"), log: () => undefined });
    assert.equal(midJanuary.allowed, true, "the 27 Nov–26 Dec window and the December calendar month have both ended");
  });

  it("stays conservative when only one alignment has renewed", async () => {
    const kv = fakeKv();
    // Fill both windows on 10 December, then move to 28 December: the 27th-based
    // cycle has renewed, but the calendar month has not. The higher of the two
    // still blocks, so a cycle that actually starts on the 1st cannot be overrun.
    for (let i = 0; i < 260; i += 1) await reserveCall(kv, cfg, { purpose: "status", priority: "high", now: T0, log: () => undefined });
    const afterTwentySeventh = await reserveCall(kv, cfg, { purpose: "status", priority: "high", now: Date.parse("2026-12-28T00:00:00Z"), log: () => undefined });
    assert.equal(afterTwentySeventh.allowed, false);
    assert.equal(afterTwentySeventh.reason, "budget");
  });

  it("FAILS CLOSED: no counter, or a counter that errors, means no live call", async () => {
    const none = await reserveCall(null, cfg, { purpose: "status", priority: "high", now: T0 });
    assert.equal(none.allowed, false);
    assert.equal(none.reason, "budget-unavailable");
    assert.equal(none.cycle, "2026-11");
    const broken = await reserveCall(fakeKv({ failAfter: 0 }), cfg, { purpose: "status", priority: "high", now: T0 });
    assert.equal(broken.allowed, false);
  });

  it("reports usage with a state the cron answer can show", async () => {
    const kv = fakeKv();
    for (let i = 0; i < 215; i += 1) await reserveCall(kv, cfg, { purpose: "status", priority: "high", now: T0, log: () => undefined });
    const usage = await readBudgetUsage(kv, cfg, T0);
    assert.equal(usage.units, 430);
    assert.equal(usage.state, "warn");
    assert.equal(usage.cycle, "2026-11");
    assert.equal(usage.windows.length, 2);
    assert.equal((await readBudgetUsage(null, cfg, T0)).state, "unavailable");
  });
});

/* ---- dedupe and caching --------------------------------------------------- */

describe("one flight is read once, however many trips hold it", () => {
  const request = { flightNumber: "ba178", date: "2026-12-10", purpose: "status" as const, priority: "high" as const, maxAgeMs: 45 * 60_000 };

  it("answers a second trip's check for the same flight and date from the cache", async () => {
    const p = provider(() => ok());
    const d = deps({ fetchImpl: p.fetchImpl });
    const first = await getFlightByNumber(request, d);
    const second = await getFlightByNumber({ ...request, flightNumber: "BA 178" }, d);
    assert.equal(p.calls.length, 1);
    assert.equal(first.ok && first.fromCache, false);
    assert.equal(second.ok && second.fromCache, true);
    assert.equal(second.ok && second.fetchedAt, first.ok && first.fetchedAt, "the reading keeps the time the provider was actually asked");
  });

  it("does not mix up another date or another flight", async () => {
    const p = provider(() => ok());
    const d = deps({ fetchImpl: p.fetchImpl });
    await getFlightByNumber(request, d);
    await getFlightByNumber({ ...request, date: "2026-12-11" }, d);
    await getFlightByNumber({ ...request, flightNumber: "BA179" }, d);
    assert.equal(p.calls.length, 3);
  });

  it("collapses simultaneous identical requests in one process to one call", async () => {
    const p = provider(() => ok());
    const d = deps({ fetchImpl: p.fetchImpl });
    await Promise.all([getFlightByNumber(request, d), getFlightByNumber(request, d), getFlightByNumber(request, d)]);
    assert.equal(p.calls.length, 1);
  });

  it("serves a planner lookup from the cache for 24 hours, but not on day two", async () => {
    const p = provider(() => ok());
    let now = T0;
    const d = deps({ fetchImpl: p.fetchImpl, now: () => now });
    const lookup = { flightNumber: "BA178", date: "2026-12-10", purpose: "lookup" as const };
    await getFlightByNumber(lookup, d);
    now = T0 + 23 * 3600_000;
    await getFlightByNumber(lookup, d);
    assert.equal(p.calls.length, 1);
    now = T0 + 25 * 3600_000;
    await getFlightByNumber(lookup, d);
    assert.equal(p.calls.length, 2);
  });

  it("lets a fresh status call refresh what the planner lookup reads, and the other way round", async () => {
    const p = provider(() => ok());
    const d = deps({ fetchImpl: p.fetchImpl });
    await getFlightByNumber({ flightNumber: "BA178", date: "2026-12-10", purpose: "lookup" }, d);
    // A status check wants a younger answer than the 24-hour schedule: it must call.
    await getFlightByNumber({ ...request, maxAgeMs: 10 * 60_000, priority: "high" }, d);
    assert.equal(p.calls.length, 1, "a lookup a moment ago is young enough for a status check too");
    const later = deps({ fetchImpl: p.fetchImpl, kv: d.kv, now: () => T0 + 2 * 3600_000 });
    await getFlightByNumber({ ...request, maxAgeMs: 45 * 60_000 }, later);
    assert.equal(p.calls.length, 2);
    await getFlightByNumber({ flightNumber: "BA178", date: "2026-12-10", purpose: "lookup" }, later);
    assert.equal(p.calls.length, 2, "and that fresh reading then serves the lookup");
  });

  it("remembers a flight that is not on the schedule for a few hours, not forever", async () => {
    const p = provider(() => new Response(null, { status: 204 }));
    let now = T0;
    const d = deps({ fetchImpl: p.fetchImpl, now: () => now });
    const lookup = { flightNumber: "ZZ999", date: "2026-12-10", purpose: "lookup" as const };
    const first = await getFlightByNumber(lookup, d);
    assert.equal(first.ok && first.flights.length, 0);
    await getFlightByNumber(lookup, d);
    assert.equal(p.calls.length, 1);
    now = T0 + 7 * 3600_000;
    await getFlightByNumber(lookup, d);
    assert.equal(p.calls.length, 2);
  });

  it("stores only the fields the site reads", async () => {
    const kv = fakeKv();
    const p = provider(() => ok());
    await getFlightByNumber(request, deps({ fetchImpl: p.fetchImpl, kv }));
    const stored = [...kv.data.entries()].find(([k]) => k.includes(":flight:"))![1];
    assert.ok(!stored.includes("extraFieldWeNeverStore"));
    assert.deepEqual(slimFlights([LHR_FLIGHT])[0].departure?.gate, "B22");
  });

  it("paces live calls to the plan's one request a second", async () => {
    const p = provider(() => ok());
    const d = deps({ fetchImpl: p.fetchImpl });
    await getFlightByNumber(request, d);
    await getFlightByNumber({ ...request, flightNumber: "BA179" }, d);
    assert.ok(d.slept.length >= 1 && d.slept.every((ms) => ms > 0 && ms <= 1100));
  });
});

/* ---- 429s and other failures ---------------------------------------------- */

describe("a 429 and the other ways a call fails", () => {
  const request = { flightNumber: "BA178", date: "2026-12-10", purpose: "status" as const, priority: "high" as const, maxAgeMs: 45 * 60_000 };

  it("stands down on a 429, refunds the call, and does not ask again until the cooldown passes", async () => {
    const kv = fakeKv();
    const p = provider(() => new Response("Too many requests", { status: 429, headers: { "retry-after": "120" } }));
    let now = T0;
    const d = deps({ kv, fetchImpl: p.fetchImpl, now: () => now });
    const first = await getFlightByNumber(request, d);
    assert.deepEqual(first.ok, false);
    assert.equal(!first.ok && first.reason, "rate-limited");
    assert.equal(kv.data.get(budgetKeys.units("2026-11", 27)), "0", "a refused call is not counted against the month");
    const second = await getFlightByNumber({ ...request, flightNumber: "BA180" }, d);
    assert.equal(!second.ok && second.reason, "rate-limited");
    assert.equal(p.calls.length, 1, "the second flight did not even try");
    now = T0 + 3 * 60_000;
    resetAdbProcessMemory();
    const third = await getFlightByNumber(request, { ...d, now: () => now });
    assert.equal(p.calls.length, 2, "after the Retry-After it tries again");
    assert.equal(!third.ok && third.reason, "rate-limited");
  });

  it("treats a quota message as 'out for the month' and stands down until the cycle renews", async () => {
    const kv = fakeKv();
    const p = provider(() => new Response(JSON.stringify({ message: "You have exceeded the MONTHLY quota for units on your current plan, BASIC" }), { status: 429 }));
    const d = deps({ kv, fetchImpl: p.fetchImpl });
    const r = await getFlightByNumber(request, d);
    assert.equal(!r.ok && r.reason, "rate-limited");
    assert.ok(!r.ok && (r.retryAfterSeconds ?? 0) > 20 * 24 * 3600, "about three weeks, not fifteen minutes");
  });

  it("hands back an older cached schedule when the live call cannot be made", async () => {
    const kv = fakeKv();
    let now = T0;
    const good = provider(() => ok());
    await getFlightByNumber({ ...request, purpose: "lookup" }, deps({ kv, fetchImpl: good.fetchImpl, now: () => now }));
    now = T0 + 30 * 3600_000;
    const bad = provider(() => new Response("slow down", { status: 429 }));
    const r = await getFlightByNumber({ ...request, purpose: "lookup", maxAgeMs: 24 * 3600_000 }, deps({ kv, fetchImpl: bad.fetchImpl, now: () => now }));
    assert.equal(r.ok, false);
    assert.equal(!r.ok && r.stale?.flights[0].number, "BA 178");
  });

  it("makes no call at all past the guard, and says why", async () => {
    const kv = fakeKv();
    kv.data.set(budgetKeys.units("2026-11", 27), "510");
    const p = provider(() => ok());
    const r = await getFlightByNumber(request, deps({ kv, fetchImpl: p.fetchImpl }));
    assert.equal(p.calls.length, 0);
    assert.equal(!r.ok && r.reason, "budget");
    assert.equal(kv.data.get(budgetKeys.units("2026-11", 27)), "510", "the refused reservation was handed back");
  });

  it("makes no call when Redis is not configured or is down", async () => {
    const p = provider(() => ok());
    const none = await getFlightByNumber(request, deps({ kv: null, fetchImpl: p.fetchImpl }));
    const down = await getFlightByNumber({ ...request, flightNumber: "BA181" }, deps({ kv: fakeKv({ failAfter: 0 }), fetchImpl: p.fetchImpl }));
    assert.equal(p.calls.length, 0);
    assert.equal(!none.ok && none.reason, "budget-unavailable");
    assert.equal(!down.ok && down.reason, "budget-unavailable");
  });

  it("makes no call without a key", async () => {
    const p = provider(() => ok());
    const r = await getFlightByNumber(request, deps({ fetchImpl: p.fetchImpl, env: { AERODATABOX_API_KEY: "  " } }));
    assert.equal(!r.ok && r.reason, "unconfigured");
    assert.equal(p.calls.length, 0);
  });

  it("gives back the call and stands down for an hour when the key is refused", async () => {
    const kv = fakeKv();
    const p = provider(() => new Response("nope", { status: 403 }));
    const d = deps({ kv, fetchImpl: p.fetchImpl });
    const r = await getFlightByNumber(request, d);
    assert.equal(!r.ok && r.reason, "rejected");
    assert.equal(kv.data.get(budgetKeys.units("2026-11", 27)), "0");
    await getFlightByNumber({ ...request, flightNumber: "BA182" }, d);
    assert.equal(p.calls.length, 1);
  });

  it("keeps the call counted when the provider times out or errors, because it may have been billed", async () => {
    const kv = fakeKv();
    const p = provider(() => {
      throw new Error("network");
    });
    const r = await getFlightByNumber(request, deps({ kv, fetchImpl: p.fetchImpl }));
    assert.equal(!r.ok && r.reason, "error");
    assert.equal(kv.data.get(budgetKeys.units("2026-11", 27)), "2");
  });

  it("never retries inside one request", async () => {
    const p = provider(() => new Response("boom", { status: 500 }));
    await getFlightByNumber(request, deps({ fetchImpl: p.fetchImpl }));
    assert.equal(p.calls.length, 1);
  });
});

/* ---- the schedule windows ------------------------------------------------- */

describe("the recheck ladder", () => {
  // New York 19:00 -> London 07:05 next day. JFK is UTC-5 by longitude, so the
  // departure instant is 2026-12-11T00:00Z and landing is 2026-12-11T07:00Z (LHR is UTC+0).
  const flight = { from: "JFK", to: "LHR", date: "2026-12-10", departTime: "19:00", arriveTime: "07:05", arriveDate: "2026-12-11" };
  const departure = Date.parse("2026-12-11T00:00:00Z");
  const H = 3600_000;
  const prior = (msAgo: number, now: number, status: "on-time" | "landed" = "on-time") => ({ checkedAt: new Date(now - msAgo).toISOString(), status });

  it("estimates the departure from the booked clock time and the airport's longitude", () => {
    assert.equal(estimateFlightInstants(flight)?.departure, departure);
  });

  it("makes no live call more than 24 hours before departure", () => {
    for (const hours of [25, 48, 24 * 14]) {
      const plan = flightCheckPlan(flight, undefined, departure - hours * H);
      assert.equal(plan.due, false, `${hours}h out`);
      assert.equal(plan.reason, "too-early");
    }
  });

  it("begins at 24 hours, then waits 6 hours between looks until 6 hours out", () => {
    const now = departure - 24 * H;
    assert.equal(flightCheckPlan(flight, undefined, now).due, true);
    assert.equal(flightCheckPlan(flight, undefined, now).phase, "day");
    assert.equal(flightCheckPlan(flight, prior(2 * H, now), now).due, false);
    assert.equal(flightCheckPlan(flight, prior(6 * H, departure - 18 * H), departure - 18 * H).due, true);
  });

  it("looks every 90 minutes from 6 hours out, and every 30 in the last hour", () => {
    assert.equal(flightCheckPlan(flight, prior(60 * 60_000, departure - 5 * H), departure - 5 * H).due, false);
    assert.equal(flightCheckPlan(flight, prior(90 * 60_000, departure - 5 * H), departure - 5 * H).due, true);
    assert.equal(flightCheckPlan(flight, prior(30 * 60_000, departure - 0.5 * H), departure - 0.5 * H).phase, "final");
    assert.equal(flightCheckPlan(flight, prior(20 * 60_000, departure - 0.5 * H), departure - 0.5 * H).due, false);
    assert.equal(flightCheckPlan(flight, prior(30 * 60_000, departure - 0.5 * H), departure - 0.5 * H).due, true);
  });

  it("marks the day phase as droppable and everything closer as high priority", () => {
    assert.equal(flightCheckPlan(flight, undefined, departure - 12 * H).priority, "normal");
    assert.equal(flightCheckPlan(flight, undefined, departure - 3 * H).priority, "high");
    assert.equal(flightCheckPlan(flight, undefined, departure - 0.5 * H).priority, "high");
  });

  it("stops after arrival, and stops early on a landed or cancelled flight", () => {
    const landing = estimateFlightInstants(flight)!.arrival;
    assert.equal(flightCheckPlan(flight, undefined, landing + FLIGHT_CHECK_LADDER.afterLandingGraceMs - 60_000).due, true);
    const after = flightCheckPlan(flight, undefined, landing + FLIGHT_CHECK_LADDER.afterLandingGraceMs + 60_000);
    assert.equal(after.due, false);
    assert.equal(after.reason, "finished");
    assert.equal(flightCheckPlan(flight, prior(6 * H, departure + 2 * H, "landed"), departure + 2 * H).due, false);
    assert.equal(flightCheckPlan(flight, { checkedAt: new Date(departure).toISOString(), status: "cancelled" }, departure + 2 * H).due, false);
  });

  it("falls back to midday local when no departure time is booked, and to nothing when the date is unreadable", () => {
    assert.ok(estimateFlightInstants({ from: "JFK", date: "2026-12-10" }));
    assert.equal(flightCheckPlan({ date: "next Tuesday" }, undefined, departure).due, false);
  });

  it("a full flight costs about 13 live calls when every call goes live and the job ticks every 30 minutes", () => {
    const times = simulateLiveCheckTimes(flight);
    assert.ok(times.length >= 11 && times.length <= 15, `got ${times.length}`);
    assert.ok(times[0] >= departure - 24 * H - 30 * 60_000, "nothing before the 24-hour mark");
    assert.ok(times[times.length - 1] <= estimateFlightInstants(flight)!.arrival + H, "nothing after landing plus the grace hour");
    // The old schedule spent 72 calls on the last day alone.
    assert.ok(times.length < 72 / 4);
  });

  it("a month of five fully followed round trips (10 flights) fits under the guard with every call going live", async () => {
    const cfg = readBudgetConfig({});
    const kv = fakeKv();
    let refused = 0;
    // Ten flights' worth of ladder calls, plus a planner lookup and a half for each flight.
    const calls = simulateLiveCheckTimes(flight).length * 10 + 15;
    for (let i = 0; i < calls; i += 1) {
      const purpose = i < 15 ? "lookup" : "status";
      const r = await reserveCall(kv, cfg, { purpose, priority: "high", now: T0, log: () => undefined });
      if (!r.allowed) refused += 1;
    }
    assert.equal(refused, 0);
    assert.ok(Number(kv.data.get(budgetKeys.units("2026-11", 27))) <= budgetLimits(cfg).guardUnits);
    assert.ok(Number(kv.data.get(budgetKeys.units("2026-12", 1))) <= budgetLimits(cfg).guardUnits);
  });

  it("a month of eight fully followed round trips still fits under the 600-unit guard", async () => {
    const cfg = readBudgetConfig({});
    const kv = fakeKv();
    let refused = 0;
    const calls = simulateLiveCheckTimes(flight).length * 16 + 24;
    for (let i = 0; i < calls; i += 1) {
      const r = await reserveCall(kv, cfg, { purpose: i < 24 ? "lookup" : "status", priority: "high", now: T0, log: () => undefined });
      if (!r.allowed) refused += 1;
    }
    assert.equal(refused, 0);
    assert.ok(Number(kv.data.get(budgetKeys.units("2026-11", 27))) <= budgetLimits(cfg).guardUnits);
  });

  it("and a month of twelve round trips is held at the guard instead of running through the cap", async () => {
    const cfg = readBudgetConfig({});
    const kv = fakeKv();
    const calls = simulateLiveCheckTimes(flight).length * 24 + 36;
    for (let i = 0; i < calls; i += 1) await reserveCall(kv, cfg, { purpose: "status", priority: "high", now: T0, log: () => undefined });
    assert.equal(kv.data.get(budgetKeys.units("2026-11", 27)), String(budgetLimits(cfg).guardUnits));
    assert.equal(kv.data.get(budgetKeys.units("2026-12", 1)), String(budgetLimits(cfg).guardUnits));
    assert.ok(budgetLimits(cfg).guardUnits < cfg.monthlyUnits);
  });
});

/* ---- the fallback label --------------------------------------------------- */

describe("the honest fallback when there is no live reading", () => {
  const flight = { id: "f1", from: "JFK", to: "LHR", date: "2026-12-10", departTime: "19:00", arriveTime: "07:05", arriveDate: "2026-12-11" };

  it("labels booked times 'Live status unavailable' with source and checkedAt, never 'On time'", () => {
    const view = flightStatusView(flight, undefined, { now: T0, unavailable: "budget" });
    assert.equal(view.live, false);
    assert.equal(view.label, "Live status unavailable");
    assert.equal(view.source, "booked");
    assert.equal(view.sourceLabel, "Booked times");
    assert.equal(view.checkedAt, null);
    assert.equal(view.status, "scheduled");
    assert.equal(view.reason, "budget");
    assert.deepEqual(view.scheduled, { departDate: "2026-12-10", departTime: "19:00", arriveDate: "2026-12-11", arriveTime: "07:05" });
    assert.equal(view.minimumConnectionMinutes, null, "no table yet: the hook answers 'not known'");
  });

  it("says live status starts 24 hours out when it is simply too early", () => {
    const view = flightStatusView(flight, undefined, { now: T0 });
    assert.equal(view.reason, "too-early");
    assert.match(view.label, /24 hours before departure/);
  });

  it("shows a real reading as live, with where it came from and when", () => {
    const snapshot = { flightId: "f1", status: "delayed" as const, delayMinutes: 45, departureGate: "B22", checkedAt: new Date(T0 - 10 * 60_000).toISOString(), source: "aerodatabox" as const };
    const view = flightStatusView(flight, snapshot, { now: T0 });
    assert.equal(view.live, true);
    assert.equal(view.label, "Delayed 45 min");
    assert.equal(view.source, "aerodatabox");
    assert.equal(view.checkedAt, snapshot.checkedAt);
    assert.equal(view.departureGate, "B22");
  });

  it("does not present an old reading as live: it falls back and keeps the time it was taken", () => {
    const snapshot = { flightId: "f1", status: "on-time" as const, checkedAt: new Date(T0 - 5 * 3600_000).toISOString() };
    const view = flightStatusView(flight, snapshot, { now: T0, maxAgeMs: 3600_000, unavailable: "budget" });
    assert.equal(view.live, false);
    assert.equal(view.label, "Live status unavailable");
    assert.equal(view.checkedAt, snapshot.checkedAt);
  });
});

describe("a status reading through the one door", () => {
  it("reports the time the provider was asked, flags a shared answer, and maps the provider's fields", async () => {
    const p = provider(() => ok());
    const d = deps({ fetchImpl: p.fetchImpl });
    const first = await readFlightStatus("f1", "BA178", "2026-12-10", { deps: d, priority: "high", maxAgeMs: 45 * 60_000 });
    const second = await readFlightStatus("f2", "BA178", "2026-12-10", { deps: d, priority: "high", maxAgeMs: 45 * 60_000 });
    assert.equal(p.calls.length, 1);
    assert.ok(first.ok && second.ok);
    if (first.ok && second.ok) {
      assert.equal(first.snapshot.departureGate, "B22");
      assert.equal(first.snapshot.status, "on-time");
      assert.equal(first.snapshot.fromCache, false);
      assert.equal(second.snapshot.fromCache, true);
      assert.equal(second.snapshot.checkedAt, first.snapshot.checkedAt);
      assert.equal(second.snapshot.flightId, "f2");
    }
  });

  it("returns the reason instead of a guess when the budget is spent", async () => {
    const kv = fakeKv();
    kv.data.set(budgetKeys.units("2026-11", 27), "510");
    const p = provider(() => ok());
    const r = await readFlightStatus("f1", "BA178", "2026-12-10", { deps: deps({ kv, fetchImpl: p.fetchImpl }), priority: "high" });
    assert.deepEqual(r, { ok: false, reason: "budget" });
    assert.equal(p.calls.length, 0);
  });

  it("drops normal-priority status checks once 70% is used, but still checks a flight about to leave", async () => {
    const kv = fakeKv();
    kv.data.set(budgetKeys.units("2026-11", 27), "420");
    const p = provider(() => ok());
    const d = deps({ kv, fetchImpl: p.fetchImpl });
    const normal = await readFlightStatus("f1", "BA178", "2026-12-10", { deps: d, priority: "normal" });
    assert.equal(normal.ok, false);
    assert.equal(p.calls.length, 0);
    const high = await readFlightStatus("f1", "BA178", "2026-12-10", { deps: d, priority: "high" });
    assert.equal(high.ok, true);
    assert.equal(p.calls.length, 1);
  });
});

/* ---- no new callers -------------------------------------------------------- */

describe("there is still one door to AeroDataBox", () => {
  function sources(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir)) {
      if (entry === "node_modules" || entry === ".next" || entry.startsWith(".")) continue;
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) sources(path, out);
      else if (/\.(ts|tsx)$/.test(path)) out.push(path);
    }
    return out;
  }

  it("only lib/aerodatabox.ts talks to the provider", () => {
    const offenders = ["app", "lib", "components", "data"]
      .flatMap((d) => sources(d))
      .filter((f) => f !== "lib/aerodatabox.ts")
      .filter((f) => /aerodatabox\.p\.rapidapi\.com|X-RapidAPI-Key|X-RapidAPI-Host/i.test(readFileSync(f, "utf8")));
    assert.deepEqual(offenders, []);
  });

  it("both existing callers go through it", () => {
    for (const file of ["app/api/flights/lookup/route.ts", "lib/flight-status.ts"]) {
      assert.match(readFileSync(file, "utf8"), /getFlightByNumber/, file);
    }
  });

  it("the cron answer reports usage so the quota can be watched", () => {
    assert.match(readFileSync("app/api/cron/flight-status/route.ts", "utf8"), /flightBudget/);
  });
});

describe("the planner's lookup route when no live call is possible", () => {
  it("says live lookup is unavailable and calls nothing, rather than guessing a flight", async () => {
    const saved = { key: process.env.AERODATABOX_API_KEY, url: process.env.UPSTASH_REDIS_REST_URL, token: process.env.UPSTASH_REDIS_REST_TOKEN, fetch: globalThis.fetch };
    process.env.AERODATABOX_API_KEY = "test-key";
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    let network = 0;
    globalThis.fetch = (async () => {
      network += 1;
      throw new Error("the network must not be touched");
    }) as typeof fetch;
    try {
      const { POST } = await import("@/app/api/flights/lookup/route");
      const res = await POST(new Request("https://example.test/api/flights/lookup", { method: "POST", body: JSON.stringify({ flightNumber: "BA178", date: "2026-12-10" }) }));
      const body = (await res.json()) as Record<string, unknown>;
      assert.equal(body.available, false);
      assert.equal(body.liveLookup, "unavailable");
      assert.equal(body.unavailableReason, "budget-unavailable");
      assert.match(String(body.reason), /enter the flight details by hand/i);
      assert.equal(network, 0);
    } finally {
      process.env.AERODATABOX_API_KEY = saved.key;
      if (saved.key === undefined) delete process.env.AERODATABOX_API_KEY;
      if (saved.url !== undefined) process.env.UPSTASH_REDIS_REST_URL = saved.url;
      if (saved.token !== undefined) process.env.UPSTASH_REDIS_REST_TOKEN = saved.token;
      globalThis.fetch = saved.fetch;
    }
  });
});
