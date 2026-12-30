/**
 * Pro-only live flight-change alerts (G12 / F-038): gate, delay, time change,
 * cancellation and diversion pushes + emails via AeroDataBox (RapidAPI).
 *
 * Strictly off unless WGI_CONFIG.PRO_AERODATABOX_API_KEY is set, and runs ONLY
 * for accounts in WGI_CONFIG.PRO_ACCOUNTS. Includes a hard monthly budget guard
 * (default 350 units/month, under RapidAPI Basic's 400-unit free cap).
 */

import { getWgiSetting } from "@/lib/wgi-config";
import { getProAccounts, isProEmail } from "@/lib/pro";
import { parseLocal } from "@/lib/flight-lookup";
import {
  alertsFromStatusChange,
  flightRecheckMs,
  type FlightStatusSnapshot,
  type FlightStatusValue,
  type TripAlert,
} from "@/data/trip-alerts";

function nextAlertId(): string {
  return `al_${crypto.randomUUID().slice(0, 12)}`;
}

type EnvMap = Record<string, string | undefined>;
type AdbTime = { local?: string };
type AdbEndpoint = { scheduledTime?: AdbTime; revisedTime?: AdbTime; terminal?: string; gate?: string };
type AdbFlight = { number?: string; status?: string; departure?: AdbEndpoint; arrival?: AdbEndpoint };

export const DEFAULT_PRO_ADB_MONTHLY_BUDGET = 350;
const FLIGHT_CHECK_WINDOW_DAYS = 3;

const memoryMonthlyUsage = new Map<string, number>();

export function proFlightAlertsConfigured(env?: EnvMap): boolean {
  return Boolean(getWgiSetting("PRO_AERODATABOX_API_KEY", env)?.trim());
}

export function proAdbMonthlyBudget(env?: EnvMap): number {
  const raw = Number(getWgiSetting("PRO_AERODATABOX_MONTHLY_BUDGET", env));
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : DEFAULT_PRO_ADB_MONTHLY_BUDGET;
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

/** Claim one AeroDataBox lookup unit from the monthly budget. */
export async function claimAdbBudgetUnit(
  env?: EnvMap,
  now = new Date(),
): Promise<{ allowed: boolean; used: number; limit: number }> {
  const limit = proAdbMonthlyBudget(env);
  const ym = monthKey(now);
  const redisKey = `white-glove:pro:adb:${ym}`;
  const cfg = upstashConfig(env);
  if (cfg) {
    try {
      const res = await fetch(`${cfg.url}/pipeline`, {
        method: "POST",
        headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
        body: JSON.stringify([
          ["INCR", redisKey],
          ["EXPIRE", redisKey, 40 * 86400],
        ]),
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) {
        const rows = (await res.json()) as { result?: unknown }[];
        const used = Number(rows[0]?.result ?? 0);
        if (used > limit) return { allowed: false, used, limit };
        return { allowed: true, used, limit };
      }
    } catch {
      // Fail closed on budget error to protect free tier.
      return { allowed: false, used: limit, limit };
    }
  }
  const used = (memoryMonthlyUsage.get(ym) ?? 0) + 1;
  if (used > limit) return { allowed: false, used: memoryMonthlyUsage.get(ym) ?? limit, limit };
  memoryMonthlyUsage.set(ym, used);
  return { allowed: true, used, limit };
}

/** Tests only. */
export function resetProAdbBudgetMemory(): void {
  memoryMonthlyUsage.clear();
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

export type ProFlightCheckResult =
  | { ok: true; snapshot: FlightStatusSnapshot }
  | { ok: false; reason: "unconfigured" | "budget-exhausted" | "not-found" | "upstream-error" };

/** Fetch one flight's live status via AeroDataBox (RapidAPI) with monthly budget guard. */
export async function fetchProFlightStatus(
  flightId: string,
  flightNumber: string,
  date: string,
  options?: { env?: EnvMap; fetchImpl?: typeof fetch; now?: Date },
): Promise<ProFlightCheckResult> {
  const key = getWgiSetting("PRO_AERODATABOX_API_KEY", options?.env)?.trim();
  if (!key) return { ok: false, reason: "unconfigured" };

  const budget = await claimAdbBudgetUnit(options?.env, options?.now);
  if (!budget.allowed) return { ok: false, reason: "budget-exhausted" };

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
    if (!res.ok) return { ok: false, reason: res.status === 404 ? "not-found" : "upstream-error" };
    const raw = (await res.json().catch(() => null)) as AdbFlight[] | AdbFlight | null;
    const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
    const chosen = list.find((f) => parseLocal(f.departure?.scheduledTime?.local)?.date === date) ?? list[0];
    if (!chosen) return { ok: false, reason: "not-found" };

    const scheduled = toMinutes(chosen.departure?.scheduledTime?.local);
    const revised = toMinutes(chosen.departure?.revisedTime?.local);
    const delayMinutes =
      scheduled !== null && revised !== null && revised > scheduled ? revised - scheduled : undefined;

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
        checkedAt: (options?.now ?? new Date()).toISOString(),
      },
    };
  } catch {
    return { ok: false, reason: "upstream-error" };
  }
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
  const lines = alerts.map((a) => `• ${a.title}${a.note ? " — " + a.note : ""}`).join("\n");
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
        text: `Flight updates for ${tripTitle || "your trip"}:\n\n${lines}\n`,
      }),
      signal: AbortSignal.timeout(5000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Run live flight-change checks for Pro accounts only.
 * Returns immediately with zero Redis/network work when unconfigured or no Pro accounts exist.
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
  const cache = new Map<string, FlightStatusSnapshot>();
  const nowMs = Date.now();
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const cutoff = new Date(nowMs + FLIGHT_CHECK_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);

  for (const email of proAccounts) {
    if (!isProEmail(email, env) || budgetExhausted) continue;
    const data = await getAccountData(email).catch(() => null);
    if (!data) continue;
    const { trips } = withTrips(data);
    for (const trip of trips) {
      if (budgetExhausted) break;
      const flights = trip.itinerary?.flights ?? [];
      const candidates = flights.filter((f) => f.flightNo?.trim() && f.date && f.date >= today && f.date <= cutoff);
      if (candidates.length === 0) continue;

      const checkedStatuses: Record<string, FlightStatusSnapshot> = {};
      const newAlerts: TripAlert[] = [];

      for (const flight of candidates) {
        const prev = trip.flightStatus?.[flight.id];
        if (prev && nowMs - Date.parse(prev.checkedAt) < flightRecheckMs(flight.date, nowMs)) continue;
        const key = `${flight.flightNo!.trim().toUpperCase()}@${flight.date}`;
        let snap = cache.get(key);
        if (!snap) {
          const res = await fetchProFlightStatus(flight.id, flight.flightNo!.trim(), flight.date, { env });
          if (!res.ok) {
            if (res.reason === "budget-exhausted") {
              budgetExhausted = true;
              break;
            }
            continue;
          }
          snap = res.snapshot;
          cache.set(key, snap);
          checked += 1;
        }
        const label = [flight.airline, flight.flightNo].filter(Boolean).join(" ") || `${flight.from} → ${flight.to}`;
        newAlerts.push(...alertsFromStatusChange(label, prev, { ...snap, flightId: flight.id }, nextAlertId));
        checkedStatuses[flight.id] = { ...snap, flightId: flight.id };
      }

      if (Object.keys(checkedStatuses).length === 0) continue;
      await mergeTripFlightStatus(email, trip.id, checkedStatuses, newAlerts);

      if (newAlerts.length > 0) {
        alerted += newAlerts.length;
        const first = newAlerts[0];
        await pushToTripSubscribers(email, trip.id, {
          title: first.title,
          body: first.note || trip.name || "Flight update",
          url: trip.shareId ? `/i/${trip.shareId}/app` : "/account",
        }).catch(() => 0);
        await sendProFlightAlertEmail(email, trip.name || trip.itinerary?.title || "Your trip", newAlerts, env);
      }
    }
  }

  return { checked, alerted, budgetExhausted };
}
