/**
 * Pro-only live flight-change alerts (G12 / F-038): gate, delay, time change,
 * cancellation and diversion pushes + emails via AeroDataBox (RapidAPI).
 *
 * Uses the existing grandfathered AERODATABOX_API_KEY binding (600 units/month)
 * first, falling back to WGI_CONFIG.PRO_AERODATABOX_API_KEY only if set.
 * Shares the 600-unit monthly budget guard (warn 70%, stop 85%, fail closed)
 * and per-(flightNumber, date) cache with planner lookup and lib/flight-status.ts.
 * Uses the sparse alerts recheck ladder (~22 units per tracked flight).
 */

import { getProAccounts, isProEmail } from "@/lib/pro";
import { parseLocal } from "@/lib/flight-lookup";
import {
  AERODATABOX_ATTRIBUTION,
  aeroDataBoxApiKey,
  claimAeroDataBoxUnits,
  fetchSharedAeroDataBoxFlight,
  resetAeroDataBoxMemory,
  sparseFlightRecheckMs,
  type AdbFlightRecord,
} from "@/lib/aerodatabox-budget";
import {
  alertsFromStatusChange,
  type FlightStatusSnapshot,
  type FlightStatusValue,
  type TripAlert,
} from "@/data/trip-alerts";

type EnvMap = Record<string, string | undefined>;

export { AERODATABOX_ATTRIBUTION, sparseFlightRecheckMs };

export function proFlightAlertsConfigured(env?: EnvMap): boolean {
  return Boolean(aeroDataBoxApiKey(env));
}

export async function claimAdbBudgetUnit(env?: EnvMap, now = new Date()) {
  return claimAeroDataBoxUnits(2, { env, now });
}

export function resetProAdbBudgetMemory(): void {
  resetAeroDataBoxMemory();
}

function toMinutes(value?: string): number | null {
  const parsed = parseLocal(value);
  if (!parsed) return null;
  const [h, m] = parsed.time.split(":").map(Number);
  return h * 60 + m;
}

function mapStatus(raw?: string): FlightStatusValue {
  const s = (raw || "").toLowerCase();
  if (s.includes("cancel")) return "cancelled";
  if (s.includes("divert")) return "diverted";
  if (s.includes("delay")) return "delayed";
  if (s.includes("depart") || s.includes("enroute") || s.includes("en route")) return "departed";
  if (s.includes("arriv") || s.includes("landed")) return "landed";
  if (
    s.includes("expect") ||
    s.includes("schedul") ||
    s.includes("checkin") ||
    s.includes("boarding") ||
    s.includes("on time") ||
    s.includes("ontime")
  ) {
    return "on-time";
  }
  return "unknown";
}

function nextAlertId(): string {
  return `al_${crypto.randomUUID().slice(0, 12)}`;
}

export type ProFlightCheckResult =
  | {
      ok: true;
      snapshot: FlightStatusSnapshot;
      cached: boolean;
      warning: boolean;
      attribution: typeof AERODATABOX_ATTRIBUTION;
    }
  | {
      ok: false;
      reason: "unconfigured" | "budget-exhausted" | "storage-error" | "not-found" | "upstream-error";
    };

function snapshotFromAdb(flightId: string, chosen: AdbFlightRecord, now: Date): FlightStatusSnapshot {
  const scheduled = toMinutes(chosen.departure?.scheduledTime?.local);
  const revised = toMinutes(chosen.departure?.revisedTime?.local);
  const delayMinutes =
    scheduled !== null && revised !== null && revised > scheduled ? revised - scheduled : undefined;
  return {
    flightId,
    status: mapStatus(chosen.status),
    departureGate: chosen.departure?.gate,
    departureTerminal: chosen.departure?.terminal,
    arrivalGate: chosen.arrival?.gate,
    arrivalTerminal: chosen.arrival?.terminal,
    delayMinutes,
    checkedAt: now.toISOString(),
  };
}

/** Fetch one flight's live status via shared AeroDataBox cache & 600-unit monthly budget guard. */
export async function fetchProFlightStatus(
  flightId: string,
  flightNumber: string,
  date: string,
  options?: { env?: EnvMap; fetchImpl?: typeof fetch; now?: Date; ttlSeconds?: number; onWarn?: (msg: string) => void },
): Promise<ProFlightCheckResult> {
  const res = await fetchSharedAeroDataBoxFlight(flightNumber, date, options);
  if (!res.ok) {
    if (res.reason === "unconfigured") return { ok: false, reason: "unconfigured" };
    if (res.reason === "budget-exhausted") return { ok: false, reason: "budget-exhausted" };
    if (res.reason === "storage-error") return { ok: false, reason: "storage-error" };
    if (res.reason === "not-found") return { ok: false, reason: "not-found" };
    return { ok: false, reason: "upstream-error" };
  }
  const chosen = res.flights.find((f) => parseLocal(f.departure?.scheduledTime?.local)?.date === date) ?? res.flights[0];
  if (!chosen) return { ok: false, reason: "not-found" };

  return {
    ok: true,
    snapshot: snapshotFromAdb(flightId, chosen, options?.now ?? new Date()),
    cached: res.cached,
    warning: res.warning,
    attribution: AERODATABOX_ATTRIBUTION,
  };
}

/** Build the plain-text body for a flight-change email, including required AeroDataBox attribution. */
export function renderProFlightAlertEmailText(tripTitle: string, alerts: TripAlert[]): string {
  const lines = alerts.map((a) => `• ${a.title}${a.note ? " — " + a.note : ""}`).join("\n");
  return `Flight updates for ${tripTitle || "your trip"}:\n\n${lines}\n\n${AERODATABOX_ATTRIBUTION}\n`;
}

/** Build the push body for a flight-change alert, including compact AeroDataBox attribution. */
export function renderProFlightAlertPushBody(alert: TripAlert, fallback: string): string {
  const base = alert.note || fallback || "Flight update";
  return `${base} · ${AERODATABOX_ATTRIBUTION}`;
}

/** Send a concise flight-change email via Resend when RESEND_API_KEY is configured. */
export async function sendProFlightAlertEmail(
  to: string,
  tripTitle: string,
  alerts: TripAlert[],
  env?: EnvMap,
): Promise<boolean> {
  const apiKey = (env ?? process.env).RESEND_API_KEY?.trim();
  if (!apiKey || alerts.length === 0) return false;
  const subject = `Flight update: ${tripTitle || "Your trip"}`;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "White Glove Itineraries <no-reply@whitegloveitineraries.com>",
        to: [to],
        subject,
        text: renderProFlightAlertEmailText(tripTitle, alerts),
      }),
      signal: AbortSignal.timeout(5000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function estimatedDepartureMs(date: string, departTime?: string): number {
  const time = departTime && /^\d{2}:\d{2}$/.test(departTime.trim()) ? departTime.trim() : "12:00";
  return Date.parse(`${date}T${time}:00Z`);
}

/**
 * Run live flight-change checks for Pro accounts only using the sparse recheck
 * ladder (~22 units/flight) and shared AeroDataBox cache/budget.
 */
export async function runProFlightStatusSweep(
  env?: EnvMap,
): Promise<{ checked: number; alerted: number; budgetExhausted: boolean }> {
  if (!proFlightAlertsConfigured(env)) return { checked: 0, alerted: 0, budgetExhausted: false };
  const proAccounts = getProAccounts(env);
  if (proAccounts.size === 0) return { checked: 0, alerted: 0, budgetExhausted: false };

  const { getAccountData, mergeTripFlightStatus, pushToTripSubscribers, withTrips } = await import("@/lib/account-store");

  let checked = 0;
  let alerted = 0;
  let budgetExhausted = false;
  const nowMs = Date.now();

  for (const email of proAccounts) {
    if (!isProEmail(email, env) || budgetExhausted) continue;
    const data = await getAccountData(email).catch(() => null);
    if (!data) continue;
    const { trips } = withTrips(data);
    for (const trip of trips) {
      if (budgetExhausted) break;
      const flights = trip.itinerary?.flights ?? [];
      const checkedStatuses: Record<string, FlightStatusSnapshot> = {};
      const newAlerts: TripAlert[] = [];

      for (const flight of flights) {
        if (!flight.flightNo?.trim() || !flight.date) continue;
        const depMs = estimatedDepartureMs(flight.date, flight.departTime);
        const cadence = sparseFlightRecheckMs(depMs, nowMs);
        if (cadence === null) continue;
        const prev = trip.flightStatus?.[flight.id];
        if (prev && nowMs - Date.parse(prev.checkedAt) < cadence) continue;

        const res = await fetchProFlightStatus(flight.id, flight.flightNo.trim(), flight.date, {
          env,
          ttlSeconds: Math.floor(cadence / 1000),
        });
        if (!res.ok) {
          if (res.reason === "budget-exhausted" || res.reason === "storage-error") {
            budgetExhausted = true;
            break;
          }
          continue;
        }
        if (!res.cached) checked += 1;
        const label = [flight.airline, flight.flightNo].filter(Boolean).join(" ") || `${flight.from} → ${flight.to}`;
        newAlerts.push(...alertsFromStatusChange(label, prev, { ...res.snapshot, flightId: flight.id }, nextAlertId));
        checkedStatuses[flight.id] = { ...res.snapshot, flightId: flight.id };
      }

      if (Object.keys(checkedStatuses).length === 0) continue;
      await mergeTripFlightStatus(email, trip.id, checkedStatuses, newAlerts);

      if (newAlerts.length > 0) {
        alerted += newAlerts.length;
        const first = newAlerts[0];
        await pushToTripSubscribers(email, trip.id, {
          title: first.title,
          body: renderProFlightAlertPushBody(first, trip.name || "Flight update"),
          url: trip.shareId ? `/i/${trip.shareId}/app` : "/account",
        }).catch(() => 0);
        await sendProFlightAlertEmail(email, trip.name || trip.itinerary?.title || "Your trip", newAlerts, env);
      }
    }
  }

  return { checked, alerted, budgetExhausted };
}
