// When a booked flight is worth a live status check, and when it is not.
//
// Pure — no network, no clock of its own. The free AeroDataBox plan allows 400
// API units a month (a flight-number call costs 2), so the old cadence of a
// look every 20 minutes for the last 24 hours (72 calls a flight a day) could
// spend the whole month on one trip. This replaces it with a ladder that
// spends calls where a change actually matters and none where it cannot:
//
//   more than 24h before departure ... no live call at all (scheduled times)
//   24h to 6h before .................. every 6 hours
//   6h to 1h before ................... every 90 minutes
//   last hour before departure ........ every 30 minutes
//   in the air, until 1h after landing . every 3 hours
//   after that, or landed/cancelled ... never again
//
// The background job ticks every 30 minutes, so every interval below is a
// multiple of 30 and is therefore met exactly rather than rounded up.
//
// The departure instant is an ESTIMATE. A booked segment has a local clock time
// and an airport, not a time zone, so the offset is taken from the airport's
// longitude (one hour per 15 degrees). That is off by an hour or two in places
// and the ladder is built to tolerate it: the cost of being an hour early is
// one extra call, never a missed flight.

import { AIRPORTS } from "@/data/airports";
import type { FlightStatusSnapshot } from "@/data/trip-alerts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export type FlightCheckPhase = "too-early" | "day" | "approach" | "final" | "in-air" | "done";

/** "high" is spent even when the month is running low; "normal" is the first to be dropped. */
export type FlightCheckPriority = "high" | "normal";

export const FLIGHT_CHECK_LADDER = {
  /** Live checks begin this long before departure. */
  startsBeforeMs: 24 * HOUR,
  dayIntervalMs: 6 * HOUR,
  approachFromMs: 6 * HOUR,
  approachIntervalMs: 90 * MINUTE,
  finalFromMs: 1 * HOUR,
  finalIntervalMs: 30 * MINUTE,
  inAirIntervalMs: 3 * HOUR,
  /** One last look this long after the scheduled landing, for the arrival gate or terminal. */
  afterLandingGraceMs: 1 * HOUR,
  /** A scheduler tick can land a little early; do not wait a whole extra tick for it. */
  slackMs: 5 * MINUTE,
  /** With no arrival time booked, assume the flight is over this long after it left. */
  unknownFlightLengthMs: 12 * HOUR,
  /** With no departure time booked, assume midday local. */
  unknownDepartureClock: "12:00",
} as const;

type SegmentLike = {
  from?: string;
  to?: string;
  date: string;
  departTime?: string;
  arriveTime?: string;
  arriveDate?: string;
};

/** Hours ahead of UTC at an airport, from its longitude. 0 when the airport is not one we know. */
export function approximateUtcOffsetHours(airport?: string): number {
  const code = (airport || "").trim().toUpperCase();
  const known = AIRPORTS.find((a) => a.code === code);
  if (!known) return 0;
  return Math.max(-12, Math.min(14, Math.round(known.lng / 15)));
}

function instant(date: string, clock: string | undefined, offsetHours: number): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return null;
  const time = clock && /^\d{2}:\d{2}$/.test(clock) ? clock : null;
  if (!time) return null;
  const utc = Date.parse(`${date}T${time}:00Z`);
  return Number.isNaN(utc) ? null : utc - offsetHours * HOUR;
}

/** Estimated departure and landing instants (epoch ms) for a booked segment. */
export function estimateFlightInstants(segment: SegmentLike): { departure: number; arrival: number } | null {
  const clock = segment.departTime && /^\d{2}:\d{2}$/.test(segment.departTime) ? segment.departTime : FLIGHT_CHECK_LADDER.unknownDepartureClock;
  const departure = instant(segment.date, clock, approximateUtcOffsetHours(segment.from));
  if (departure === null) return null;
  const arrivalDate = segment.arriveDate || segment.date;
  let arrival = instant(arrivalDate, segment.arriveTime, approximateUtcOffsetHours(segment.to));
  if (arrival === null || arrival <= departure) arrival = departure + FLIGHT_CHECK_LADDER.unknownFlightLengthMs;
  return { departure, arrival };
}

export type FlightCheckPlan = {
  /** Which rung of the ladder this flight is on right now. */
  phase: FlightCheckPhase;
  /** True when a live status call should be made now. */
  due: boolean;
  priority: FlightCheckPriority;
  /** The gap the ladder wants between two live readings in this phase; null when none are wanted. */
  intervalMs: number | null;
  /** How old a shared cached reading may be and still stand in for a fresh call. */
  cacheMaxAgeMs: number;
  /** Why not, when `due` is false. */
  reason?: "too-early" | "recent" | "finished";
};

function phaseFor(now: number, departure: number, arrival: number): FlightCheckPhase {
  const L = FLIGHT_CHECK_LADDER;
  const untilDeparture = departure - now;
  if (now > arrival + L.afterLandingGraceMs) return "done";
  if (untilDeparture > L.startsBeforeMs) return "too-early";
  if (untilDeparture > L.approachFromMs) return "day";
  if (untilDeparture > L.finalFromMs) return "approach";
  if (untilDeparture > 0) return "final";
  return "in-air";
}

function intervalFor(phase: FlightCheckPhase): number | null {
  const L = FLIGHT_CHECK_LADDER;
  switch (phase) {
    case "day":
      return L.dayIntervalMs;
    case "approach":
      return L.approachIntervalMs;
    case "final":
      return L.finalIntervalMs;
    case "in-air":
      return L.inAirIntervalMs;
    default:
      return null;
  }
}

/**
 * Whether a booked flight should get a live status call right now, given what
 * was last read for it. `previous` is the stored reading, if any; only its
 * `checkedAt` and `status` are used. Fail-safe in one direction: a segment
 * whose date cannot be read gets NO live call, because a call that cannot be
 * placed on the ladder cannot be justified against a 400-unit month.
 */
export function flightCheckPlan(
  segment: SegmentLike,
  previous: Pick<FlightStatusSnapshot, "checkedAt" | "status"> | undefined,
  now: number,
): FlightCheckPlan {
  const times = estimateFlightInstants(segment);
  if (!times) return { phase: "too-early", due: false, priority: "normal", intervalMs: null, cacheMaxAgeMs: 0, reason: "too-early" };

  const phase = phaseFor(now, times.departure, times.arrival);
  const intervalMs = intervalFor(phase);
  const priority: FlightCheckPriority = phase === "day" ? "normal" : "high";
  const cacheMaxAgeMs = intervalMs === null ? 0 : Math.max(10 * MINUTE, Math.floor(intervalMs / 2));

  if (phase === "too-early") return { phase, due: false, priority, intervalMs, cacheMaxAgeMs, reason: "too-early" };
  if (phase === "done") return { phase, due: false, priority, intervalMs, cacheMaxAgeMs, reason: "finished" };
  // Nothing more to learn about a flight that has landed or been cancelled.
  if (previous && (previous.status === "landed" || previous.status === "cancelled")) {
    return { phase, due: false, priority, intervalMs, cacheMaxAgeMs, reason: "finished" };
  }
  if (previous && intervalMs !== null) {
    const last = Date.parse(previous.checkedAt);
    if (!Number.isNaN(last) && now - last < intervalMs - FLIGHT_CHECK_LADDER.slackMs) {
      return { phase, due: false, priority, intervalMs, cacheMaxAgeMs, reason: "recent" };
    }
  }
  return { phase, due: true, priority, intervalMs, cacheMaxAgeMs };
}

/**
 * The instants at which a flight would be read live if the job ticked every
 * `tickMs` and every call succeeded. For the usage math and the tests — not
 * used at runtime.
 */
export function simulateLiveCheckTimes(segment: SegmentLike, tickMs = 30 * MINUTE): number[] {
  const times = estimateFlightInstants(segment);
  if (!times) return [];
  const first = times.departure - FLIGHT_CHECK_LADDER.startsBeforeMs;
  const end = times.arrival + FLIGHT_CHECK_LADDER.afterLandingGraceMs;
  const checks: number[] = [];
  let previous: { checkedAt: string; status: FlightStatusSnapshot["status"] } | undefined;
  for (let now = Math.ceil(first / tickMs) * tickMs; now <= end; now += tickMs) {
    const plan = flightCheckPlan(segment, previous, now);
    if (!plan.due) continue;
    checks.push(now);
    previous = { checkedAt: new Date(now).toISOString(), status: "on-time" };
  }
  return checks;
}
