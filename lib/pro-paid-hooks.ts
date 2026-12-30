/**
 * Pro-only paid-upgrade hooks from docs/paid-upgrades-later.md:
 *  1. Gemini paid tier (no training on prompts, EU/UK AI allowed)
 *     - WGI_CONFIG.PRO_GEMINI_PAID_ENABLED = "1"
 *     - WGI_CONFIG.PRO_GEMINI_PAID_API_KEY = "<paid-tier key>"
 *     - WGI_CONFIG.PRO_GEMINI_PAID_MODEL   = "gemini-2.5-flash" (optional)
 *  2. Paid geocoder (Geoapify or LocationIQ)
 *     - WGI_CONFIG.PRO_GEOCODER_PROVIDER   = "geoapify" | "locationiq"
 *     - WGI_CONFIG.PRO_GEOCODER_API_KEY    = "<api key>"
 *
 * Every hook defaults to OFF when its WGI_CONFIG slot is empty.
 * Timezone is NEVER taken from the geocoder (always tz-lookup per lib/place-lookup.ts).
 */

import { getWgiSetting } from "@/lib/wgi-config";
import { isProEmail } from "@/lib/pro";

type EnvMap = Record<string, string | undefined>;

export const DEFAULT_PRO_GEMINI_MODEL = "gemini-2.5-flash";

export type ProGeminiResolution = {
  apiKey: string;
  model: string;
  paidTier: true;
  allowEuUk: true;
  noTraining: true;
};

export function proGeminiPaidConfigured(env?: EnvMap): boolean {
  return (
    getWgiSetting("PRO_GEMINI_PAID_ENABLED", env)?.trim() === "1" &&
    Boolean(getWgiSetting("PRO_GEMINI_PAID_API_KEY", env)?.trim())
  );
}

/** Returns the paid-tier Gemini config iff the user is Pro and the paid hook is enabled. */
export function resolveProGemini(
  email: string | null | undefined,
  env?: EnvMap,
): ProGeminiResolution | null {
  if (!isProEmail(email, env) || !proGeminiPaidConfigured(env)) return null;
  const apiKey = getWgiSetting("PRO_GEMINI_PAID_API_KEY", env)!.trim();
  const model = getWgiSetting("PRO_GEMINI_PAID_MODEL", env)?.trim() || DEFAULT_PRO_GEMINI_MODEL;
  return { apiKey, model, paidTier: true, allowEuUk: true, noTraining: true };
}

export type PaidGeocoderProvider = "geoapify" | "locationiq";

export type ProGeocodeHit = {
  label: string;
  lat: number;
  lng: number;
  countryCode?: string;
  provider: PaidGeocoderProvider;
};

export function proGeocoderConfig(env?: EnvMap): { provider: PaidGeocoderProvider; apiKey: string } | null {
  const provider = getWgiSetting("PRO_GEOCODER_PROVIDER", env)?.trim().toLowerCase();
  const apiKey = getWgiSetting("PRO_GEOCODER_API_KEY", env)?.trim() ?? "";
  if ((provider !== "geoapify" && provider !== "locationiq") || !apiKey) return null;
  return { provider, apiKey };
}

export function proGeocoderConfigured(env?: EnvMap): boolean {
  return proGeocoderConfig(env) !== null;
}

/**
 * Geocode a place via Geoapify or LocationIQ for Pro accounts only.
 * Returns null when off, non-Pro, or upstream fails so callers fall back to free Nominatim.
 */
export async function geocodePlacePro(
  query: string,
  email: string | null | undefined,
  options?: { limit?: number; env?: EnvMap; fetchImpl?: typeof fetch },
): Promise<ProGeocodeHit[] | null> {
  if (!isProEmail(email, options?.env)) return null;
  const cfg = proGeocoderConfig(options?.env);
  if (!cfg) return null;
  const clean = query.trim();
  if (!clean) return [];
  const limit = Math.max(1, Math.min(5, options?.limit ?? 5));
  const doFetch = options?.fetchImpl ?? fetch;

  try {
    if (cfg.provider === "geoapify") {
      const url = new URL("https://api.geoapify.com/v1/geocode/search");
      url.searchParams.set("text", clean);
      url.searchParams.set("limit", String(limit));
      url.searchParams.set("format", "json");
      url.searchParams.set("apiKey", cfg.apiKey);
      const res = await doFetch(url.toString(), { cache: "no-store", signal: AbortSignal.timeout(4000) });
      if (!res.ok) return null;
      const body = (await res.json().catch(() => null)) as {
        results?: { formatted?: string; lat?: number; lon?: number; country_code?: string }[];
      } | null;
      const hits: ProGeocodeHit[] = [];
      for (const r of body?.results ?? []) {
        if (typeof r.lat === "number" && typeof r.lon === "number" && r.formatted) {
          hits.push({
            label: r.formatted,
            lat: r.lat,
            lng: r.lon,
            countryCode: r.country_code?.toUpperCase(),
            provider: "geoapify",
          });
        }
      }
      return hits;
    }

    const url = new URL("https://us1.locationiq.com/v1/search");
    url.searchParams.set("q", clean);
    url.searchParams.set("format", "json");
    url.searchParams.set("limit", String(limit));
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set("key", cfg.apiKey);
    const res = await doFetch(url.toString(), { cache: "no-store", signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const body = (await res.json().catch(() => null)) as
      | { display_name?: string; lat?: string; lon?: string; address?: { country_code?: string } }[]
      | null;
    if (!Array.isArray(body)) return null;
    const hits: ProGeocodeHit[] = [];
    for (const r of body) {
      const lat = Number(r.lat);
      const lng = Number(r.lon);
      if (Number.isFinite(lat) && Number.isFinite(lng) && r.display_name) {
        hits.push({
          label: r.display_name,
          lat,
          lng,
          countryCode: r.address?.country_code?.toUpperCase(),
          provider: "locationiq",
        });
      }
    }
    return hits;
  } catch {
    return null;
  }
}
