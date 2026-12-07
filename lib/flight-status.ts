import { parseLocal } from "@/lib/flight-lookup";
import type { FlightStatusSnapshot, FlightStatusValue } from "@/data/trip-alerts";
import type { FlightCheckPriority } from "@/data/flight-check-schedule";
import { getFlightByNumber, type AdbDeps, type AdbUnavailableReason } from "@/lib/aerodatabox";

/**
 * A flight's real, current status — the same AeroDataBox endpoint
 * app/api/flights/lookup/route.ts already calls to autofill a flight's
 * schedule, read a second time for the fields that route discards: status,
 * gate, terminal, and how late it actually is. One provider, reused rather
 * than duplicated — see that route's own note on why there is only one.
 *
 * It does not call the provider itself. Every call goes through
 * lib/aerodatabox.ts, which caches by flight + date, counts against the free
 * plan's monthly budget, and stands down on a 429. When there is no live
 * reading — the budget is spent, the provider refused, the flight is not on the
 * schedule — this says so, with the reason, instead of returning a guess; the
 * caller shows the booked times labeled "live status unavailable"
 * (data/flight-status-view.ts).
 *
 * NEVER INVENTS A STATUS. AeroDataBox's own wording is read defensively and
 * mapped to a small, known set; anything unrecognized comes back "unknown"
 * rather than guessed at, and delay minutes are only ever a real difference
 * between two real timestamps AeroDataBox reported, never estimated.
 */

function toMinutes(value?: string): number | null {
  const parsed = parseLocal(value);
  if (!parsed) return null;
  const [h, m] = parsed.time.split(":").map(Number);
  // Days aren't tracked here — a delay crossing midnight will read close to
  // its true size but is not exact. Good enough for "is this significant."
  return h * 60 + m;
}

function mapStatus(raw?: string): FlightStatusValue {
  const s = (raw || "").toLowerCase();
  if (s.includes("cancel")) return "cancelled";
  if (s.includes("divert")) return "diverted";
  if (s.includes("delay")) return "delayed";
  if (s.includes("depart") || s.includes("enroute") || s.includes("en route")) return "departed";
  if (s.includes("arriv") || s.includes("landed")) return "landed";
  if (s.includes("expect") || s.includes("schedul") || s.includes("checkin") || s.includes("boarding") || s.includes("on time") || s.includes("ontime")) return "on-time";
  return raw ? "unknown" : "unknown";
}

export type FlightStatusOutcome =
  | { ok: true; snapshot: FlightStatusSnapshot }
  | { ok: false; reason: AdbUnavailableReason | "not-found" };

/**
 * Reads one flight's current status. `ok: false` carries WHY there is no live
 * reading — never a guess. The snapshot's `checkedAt` is when the provider was
 * actually asked, which for a shared cached answer is earlier than now.
 */
export async function readFlightStatus(
  flightId: string,
  flightNumber: string,
  date: string,
  options: { priority?: FlightCheckPriority; maxAgeMs?: number; deps?: AdbDeps } = {},
): Promise<FlightStatusOutcome> {
  const result = await getFlightByNumber({ flightNumber, date, purpose: "status", priority: options.priority, maxAgeMs: options.maxAgeMs }, options.deps);
  if (!result.ok) return { ok: false, reason: result.reason };
  const list = result.flights;
  const chosen = list.find((f) => parseLocal(f.departure?.scheduledTime?.local)?.date === date) ?? list[0];
  if (!chosen) return { ok: false, reason: "not-found" };

  const scheduled = toMinutes(chosen.departure?.scheduledTime?.local);
  const revised = toMinutes(chosen.departure?.revisedTime?.local);
  const delayMinutes = scheduled !== null && revised !== null && revised > scheduled ? revised - scheduled : undefined;

  return {
    ok: true,
    snapshot: {
      flightId,
      status: mapStatus(chosen.status),
      departureGate: chosen.departure?.gate,
      departureTerminal: chosen.departure?.terminal,
      arrivalGate: chosen.arrival?.gate,
      arrivalTerminal: chosen.arrival?.terminal,
      delayMinutes,
      checkedAt: result.fetchedAt,
      source: "aerodatabox",
      fromCache: result.fromCache,
    },
  };
}

/** Reads one flight's current status. Null when there is no live reading — never a guess. */
export async function checkFlightStatus(flightId: string, flightNumber: string, date: string): Promise<FlightStatusSnapshot | null> {
  const outcome = await readFlightStatus(flightId, flightNumber, date);
  return outcome.ok ? outcome.snapshot : null;
}
