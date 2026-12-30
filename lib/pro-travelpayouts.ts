/**
 * Pro-only Travelpayouts affiliate integration (extra flight search source).
 *
 * Kept completely off until WGI_CONFIG holds both PRO_TRAVELPAYOUTS_TOKEN and
 * PRO_TRAVELPAYOUTS_MARKER. Reuses mapTravelpayoutsFlights & trackedAviasalesUrl
 * from lib/travelpayouts-api.ts.
 */

import { getWgiSetting } from "@/lib/wgi-config";
import { mapTravelpayoutsFlights, trackedAviasalesUrl, type TravelpayoutsFlightOption } from "@/lib/travelpayouts-api";

type EnvMap = Record<string, string | undefined>;

export type ProTravelpayoutsConfig = {
  token: string;
  marker: string;
};

export function proTravelpayoutsConfig(env?: EnvMap): ProTravelpayoutsConfig | null {
  const token = getWgiSetting("PRO_TRAVELPAYOUTS_TOKEN", env)?.trim() ?? "";
  const marker = getWgiSetting("PRO_TRAVELPAYOUTS_MARKER", env)?.trim() ?? "";
  if (!token || !marker) return null;
  return { token, marker };
}

export function proTravelpayoutsConfigured(env?: EnvMap): boolean {
  return proTravelpayoutsConfig(env) !== null;
}

/** Build a tracked Aviasales search URL for a Pro user when Travelpayouts is configured. */
export function proAviasalesSearchUrl(
  input: { origin: string; destination: string; departDate: string; returnDate?: string },
  env?: EnvMap,
): string | null {
  const cfg = proTravelpayoutsConfig(env);
  if (!cfg) return null;
  const from = input.origin.trim().toUpperCase();
  const to = input.destination.trim().toUpperCase();
  const dep = input.departDate.match(/^\d{4}-(\d{2})-(\d{2})$/);
  if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to) || !dep) return null;
  const ret = input.returnDate?.match(/^\d{4}-(\d{2})-(\d{2})$/);
  const code = ret
    ? `/search/${from}${dep[2]}${dep[1]}${to}${ret[2]}${ret[1]}1`
    : `/search/${from}${dep[2]}${dep[1]}${to}1`;
  return trackedAviasalesUrl(code, cfg.marker) || null;
}

export async function searchProTravelpayoutsFlights(
  input: { origin: string; destination: string; departDate: string; returnDate?: string; currency?: string },
  options?: { env?: EnvMap; fetchImpl?: typeof fetch },
): Promise<{ ok: true; flights: TravelpayoutsFlightOption[] } | { ok: false; reason: "unconfigured" | "upstream-error" }> {
  const cfg = proTravelpayoutsConfig(options?.env);
  if (!cfg) return { ok: false, reason: "unconfigured" };

  const params = new URLSearchParams({
    origin: input.origin.trim().toUpperCase(),
    destination: input.destination.trim().toUpperCase(),
    departure_at: input.departDate,
    currency: (input.currency || "USD").toLowerCase(),
    sorting: "price",
    limit: "10",
    one_way: input.returnDate ? "false" : "true",
    token: cfg.token,
  });
  if (input.returnDate) params.set("return_at", input.returnDate);

  const doFetch = options?.fetchImpl ?? fetch;
  try {
    const res = await doFetch(`https://api.travelpayouts.com/aviasales/v3/prices_for_dates?${params.toString()}`, {
      headers: { "X-Access-Token": cfg.token, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return { ok: false, reason: "upstream-error" };
    const body = (await res.json().catch(() => null)) as { data?: unknown } | null;
    const raw = Array.isArray(body?.data) ? body!.data : [];
    const flights = mapTravelpayoutsFlights(
      raw as Parameters<typeof mapTravelpayoutsFlights>[0],
      {
        origin: input.origin.trim().toUpperCase(),
        destination: input.destination.trim().toUpperCase(),
        departDate: input.departDate,
        returnDate: input.returnDate,
      },
      (input.currency || "USD").toUpperCase(),
      cfg.marker,
    );
    return { ok: true, flights };
  } catch {
    return { ok: false, reason: "upstream-error" };
  }
}
