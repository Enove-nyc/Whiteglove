// What a traveler is shown for one flight's status — live when there is a live
// reading, the booked times and an honest label when there is not.
//
// Pure. The payload always carries where the information came from and when it
// was checked, so a screen never has to guess whether "On time" means "the
// airline said so a few minutes ago" or "nothing has looked yet".
//
// NEVER PRESENTS SCHEDULED TIMES AS A LIVE STATUS. Without a reading the status
// is the literal "scheduled" and the label says live status is unavailable;
// `reason` says why in a form the screen can word however it likes.

import type { FlightStatusSnapshot, FlightStatusValue } from "@/data/trip-alerts";
import { minimumConnectionMinutes } from "@/data/minimum-connection-times";

export type FlightStatusUnavailableReason =
  /** More than 24 hours out: live status starts the day before. */
  | "too-early"
  /** The free monthly quota is spent (or being kept in reserve). */
  | "budget"
  /** The provider asked us to slow down. */
  | "rate-limited"
  | "unconfigured"
  | "not-found"
  | "error"
  /** The reading is older than the schedule for this part of the trip allows. */
  | "stale";

export type FlightStatusView = {
  flightId: string;
  /** True only when `status` and the gate fields came from a provider reading. */
  live: boolean;
  /** "aerodatabox" for a reading; "booked" when only the booked times are known. */
  source: "aerodatabox" | "booked";
  sourceLabel: string;
  /** When the provider was last asked about this flight; null when it never was. */
  checkedAt: string | null;
  status: FlightStatusValue;
  /** The line to show: "On time", "Delayed 45 min", or "Live status unavailable". */
  label: string;
  reason?: FlightStatusUnavailableReason;
  scheduled: { departDate: string; departTime?: string; arriveDate?: string; arriveTime?: string };
  departureGate?: string;
  departureTerminal?: string;
  arrivalGate?: string;
  arrivalTerminal?: string;
  delayMinutes?: number;
  /** Hook for the connection check: the minimum time at the arrival airport, when a table knows it. */
  minimumConnectionMinutes: number | null;
};

type FlightLike = { id: string; from?: string; to?: string; date: string; departTime?: string; arriveTime?: string; arriveDate?: string };

const REASON_NOTE: Record<FlightStatusUnavailableReason, string> = {
  "too-early": "Live status starts 24 hours before departure",
  budget: "Live status unavailable",
  "rate-limited": "Live status unavailable",
  unconfigured: "Live status unavailable",
  "not-found": "Live status unavailable",
  error: "Live status unavailable",
  stale: "Live status unavailable",
};

function liveLabel(snapshot: FlightStatusSnapshot): string {
  switch (snapshot.status) {
    case "delayed":
      return snapshot.delayMinutes ? `Delayed ${snapshot.delayMinutes} min` : "Delayed";
    case "cancelled":
      return "Cancelled";
    case "diverted":
      return "Diverted";
    case "departed":
      return "Departed";
    case "landed":
      return "Landed";
    case "on-time":
      return "On time";
    default:
      return "Status not reported";
  }
}

/**
 * `snapshot` is the stored reading, if any. `unavailable` is why the latest
 * attempt had none (the caller knows it from the check or the budget). A stored
 * reading older than `maxAgeMs` is not shown as live.
 */
export function flightStatusView(
  flight: FlightLike,
  snapshot: FlightStatusSnapshot | undefined,
  options: { now: number; unavailable?: FlightStatusUnavailableReason; maxAgeMs?: number } = { now: Date.now() },
): FlightStatusView {
  const scheduled = { departDate: flight.date, departTime: flight.departTime, arriveDate: flight.arriveDate, arriveTime: flight.arriveTime };
  const minimum = flight.to ? minimumConnectionMinutes(flight.to) : null;
  const age = snapshot ? options.now - Date.parse(snapshot.checkedAt) : Infinity;
  const fresh = snapshot !== undefined && !Number.isNaN(age) && (options.maxAgeMs === undefined || age <= options.maxAgeMs);

  if (snapshot && fresh) {
    return {
      flightId: flight.id,
      live: true,
      source: "aerodatabox",
      sourceLabel: "AeroDataBox",
      checkedAt: snapshot.checkedAt,
      status: snapshot.status,
      label: liveLabel(snapshot),
      scheduled,
      departureGate: snapshot.departureGate,
      departureTerminal: snapshot.departureTerminal,
      arrivalGate: snapshot.arrivalGate,
      arrivalTerminal: snapshot.arrivalTerminal,
      delayMinutes: snapshot.delayMinutes,
      minimumConnectionMinutes: minimum,
    };
  }

  const reason: FlightStatusUnavailableReason = options.unavailable ?? (snapshot ? "stale" : "too-early");
  return {
    flightId: flight.id,
    live: false,
    source: "booked",
    sourceLabel: "Booked times",
    checkedAt: snapshot?.checkedAt ?? null,
    status: "scheduled",
    label: REASON_NOTE[reason],
    reason,
    scheduled,
    minimumConnectionMinutes: minimum,
  };
}
