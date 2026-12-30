/**
 * Server-side Pro entitlement (owner-only, invisible to non-Pro users).
 *
 * Reads the comma-separated email allowlist from WGI_CONFIG ("PRO_ACCOUNTS")
 * via getWgiSetting so no new Cloudflare Worker binding is needed.
 * Non-Pro users see zero Pro UI, zero badges, and receive 404 on Pro-only routes.
 */

import { getWgiSetting } from "@/lib/wgi-config";

type EnvMap = Record<string, string | undefined>;

export type ProIdentityInput =
  | string
  | {
      email?: string | null;
      accountEmail?: string | null;
      pro?: boolean;
    }
  | null
  | undefined;

/** Parse WGI_CONFIG.PRO_ACCOUNTS into a normalized lowercase Set of emails. */
export function getProAccounts(env?: EnvMap): Set<string> {
  const raw = getWgiSetting("PRO_ACCOUNTS", env)?.trim();
  if (!raw) return new Set();
  const out = new Set<string>();
  if (raw.startsWith("[")) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        for (const entry of parsed) {
          if (typeof entry === "string") {
            const clean = entry.trim().toLowerCase();
            if (clean && clean.includes("@")) out.add(clean);
          }
        }
        return out;
      }
    } catch {
      // Fall through to delimiter split.
    }
  }
  for (const part of raw.split(/[,;\s]+/)) {
    const clean = part.trim().toLowerCase();
    if (clean && clean.includes("@")) out.add(clean);
  }
  return out;
}

/** True iff the given email is in WGI_CONFIG.PRO_ACCOUNTS. */
export function isProEmail(email: string | null | undefined, env?: EnvMap): boolean {
  if (!email) return false;
  const clean = email.trim().toLowerCase();
  if (!clean) return false;
  return getProAccounts(env).has(clean);
}

/**
 * Server-side Pro check for an email or identity object.
 * Always verifies against the current PRO_ACCOUNTS config when an email is present.
 */
export function isPro(identity: ProIdentityInput, env?: EnvMap): boolean {
  if (!identity) return false;
  if (typeof identity === "string") return isProEmail(identity, env);
  const email = identity.email ?? identity.accountEmail;
  if (email) return isProEmail(email, env);
  return false;
}

/** Boolean-only status of Pro paid-service config slots (never exposes secret values). */
export function proFeatureConfig(env?: EnvMap) {
  const stripeSecret = getWgiSetting("PRO_STRIPE_TEST_SECRET_KEY", env)?.trim() ?? "";
  const stripePub = getWgiSetting("PRO_STRIPE_TEST_PUBLISHABLE_KEY", env)?.trim() ?? "";
  const duffelToken = getWgiSetting("PRO_DUFFEL_TEST_TOKEN", env)?.trim() ?? "";
  const geocoderProvider = (getWgiSetting("PRO_GEOCODER_PROVIDER", env)?.trim().toLowerCase() ?? "");
  const geocoderKey = getWgiSetting("PRO_GEOCODER_API_KEY", env)?.trim() ?? "";
  return {
    flightAlerts: Boolean((env ?? process.env).AERODATABOX_API_KEY?.trim() || getWgiSetting("PRO_AERODATABOX_API_KEY", env)?.trim()),
    priceAlerts: true,
    balancePayTestMode: stripeSecret.startsWith("sk_test_") && stripePub.startsWith("pk_test_"),
    travelpayouts: Boolean(
      getWgiSetting("PRO_TRAVELPAYOUTS_TOKEN", env)?.trim() &&
      getWgiSetting("PRO_TRAVELPAYOUTS_MARKER", env)?.trim(),
    ),
    duffelRulesTestMode: duffelToken.startsWith("duffel_test_"),
    geminiPaidTier:
      getWgiSetting("PRO_GEMINI_PAID_ENABLED", env)?.trim() === "1" &&
      Boolean(getWgiSetting("PRO_GEMINI_PAID_API_KEY", env)?.trim()),
    paidGeocoder:
      (geocoderProvider === "geoapify" || geocoderProvider === "locationiq") && Boolean(geocoderKey),
  };
}
