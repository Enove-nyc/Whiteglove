/**
 * Pro-only price-drop and fare-drop alerts for flights and hotels saved on a
 * trip (C-15, C-49, C-87).
 *
 * Uses our existing affiliate search sources:
 *  - Flights: Kayak deep link + optional Travelpayouts Data API cached fares
 *    (free with a Travelpayouts partner token).
 *  - Hotels: Stay22 Allez deep link — NEVER exposes the name "Stay22" to users;
 *    always labels it "Opens Booking.com".
 *
 * Built to stay within Cloudflare Workers Free (10 ms CPU): compact Redis JSON
 * per Pro account, at most 5 watches polled per sweep, zero work when no Pro
 * watches exist.
 */

import { kayakUrl, type SearchShape } from "@/lib/kayak-search";
import { allezUrl, stay22FromEnv } from "@/lib/stay22";
import { getProAccounts, isProEmail } from "@/lib/pro";
import { proTravelpayoutsConfigured, searchProTravelpayoutsFlights } from "@/lib/pro-travelpayouts";

type EnvMap = Record<string, string | undefined>;

export const MAX_WATCHES_PER_ACCOUNT = 20;
export const MAX_WATCHES_PER_SWEEP = 5;
export const MIN_DROP_PERCENT = 5;
export const MIN_DROP_AMOUNT = 10;

export type PriceWatchKind = "flight" | "hotel";

export type PriceWatch = {
  id: string;
  tripId: string;
  kind: PriceWatchKind;
  label: string;
  origin?: string;
  destination: string;
  departDate: string;
  returnDate?: string;
  adults?: number;
  baselinePrice: number;
  currency: string;
  lastPrice?: number;
  lowestPrice?: number;
  lastCheckedAt?: string;
  partnerUrl: string;
  /** User-facing partner label — never "Stay22". */
  partnerLabel: "Opens Kayak" | "Opens Booking.com" | "Opens Aviasales";
  createdAt: string;
};

export type PriceDropAlert = {
  watchId: string;
  tripId: string;
  kind: PriceWatchKind;
  label: string;
  previousPrice: number;
  currentPrice: number;
  dropAmount: number;
  dropPercent: number;
  currency: string;
  partnerUrl: string;
  partnerLabel: string;
  detectedAt: string;
};

const memoryWatches = new Map<string, PriceWatch[]>();

function upstashConfig(env?: EnvMap): { url: string; token: string } | null {
  const source = env ?? process.env;
  const url = source.UPSTASH_REDIS_REST_URL?.trim();
  const token = source.UPSTASH_REDIS_REST_TOKEN?.trim();
  return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}

function redisKey(email: string): string {
  return `white-glove:pro:price-watches:${email.trim().toLowerCase()}`;
}

export function buildPartnerLinkForWatch(input: {
  kind: PriceWatchKind;
  origin?: string;
  destination: string;
  departDate: string;
  returnDate?: string;
  adults?: number;
}): { partnerUrl: string; partnerLabel: "Opens Kayak" | "Opens Booking.com" } {
  if (input.kind === "flight") {
    const leg = { from: input.origin || "", to: input.destination, date: input.departDate };
    const shape: SearchShape = input.returnDate
      ? { trip: "round-trip", legs: [leg], ret: input.returnDate }
      : { trip: "one-way", legs: [leg] };
    return { partnerUrl: kayakUrl(shape), partnerLabel: "Opens Kayak" };
  }
  const settings = stay22FromEnv();
  const checkOut = input.returnDate || input.departDate;
  const adults = Math.max(1, Math.min(30, input.adults ?? 2));
  const partnerUrl = settings.aid
    ? allezUrl({ address: input.destination, checkin: input.departDate, checkout: checkOut, adults }, settings)
    : "https://www.stay22.com/allez/roam?" +
      new URLSearchParams({
        address: input.destination,
        checkin: input.departDate,
        checkout: checkOut,
        adults: String(adults),
      }).toString();
  return { partnerUrl, partnerLabel: "Opens Booking.com" };
}

/** True when currentPrice is a meaningful drop below referencePrice. */
export function evaluatePriceDrop(
  watch: PriceWatch,
  currentPrice: number,
  nowIso = new Date().toISOString(),
  overrideUrl?: { partnerUrl: string; partnerLabel: string },
): PriceDropAlert | null {
  if (!Number.isFinite(currentPrice) || currentPrice <= 0) return null;
  const reference = watch.lowestPrice ?? watch.baselinePrice;
  const dropAmount = Math.round((reference - currentPrice) * 100) / 100;
  if (dropAmount < MIN_DROP_AMOUNT) return null;
  const dropPercent = Math.round((dropAmount / reference) * 100);
  if (dropPercent < MIN_DROP_PERCENT) return null;
  return {
    watchId: watch.id,
    tripId: watch.tripId,
    kind: watch.kind,
    label: watch.label,
    previousPrice: reference,
    currentPrice,
    dropAmount,
    dropPercent,
    currency: watch.currency,
    partnerUrl: overrideUrl?.partnerUrl ?? watch.partnerUrl,
    partnerLabel: overrideUrl?.partnerLabel ?? watch.partnerLabel,
    detectedAt: nowIso,
  };
}

export async function listPriceWatches(email: string, env?: EnvMap): Promise<PriceWatch[]> {
  if (!isProEmail(email, env)) return [];
  const norm = email.trim().toLowerCase();
  const cfg = upstashConfig(env);
  if (cfg) {
    try {
      const res = await fetch(`${cfg.url}/get/${encodeURIComponent(redisKey(norm))}`, {
        headers: { Authorization: `Bearer ${cfg.token}` },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { result?: string | null };
      if (!data.result) return [];
      const parsed = JSON.parse(data.result) as unknown;
      return Array.isArray(parsed) ? (parsed as PriceWatch[]) : [];
    } catch {
      return [];
    }
  }
  return [...(memoryWatches.get(norm) ?? [])];
}

export async function savePriceWatches(email: string, watches: PriceWatch[], env?: EnvMap): Promise<boolean> {
  if (!isProEmail(email, env)) return false;
  const norm = email.trim().toLowerCase();
  const trimmed = watches.slice(0, MAX_WATCHES_PER_ACCOUNT);
  const cfg = upstashConfig(env);
  if (cfg) {
    try {
      const res = await fetch(`${cfg.url}/pipeline`, {
        method: "POST",
        headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
        body: JSON.stringify([["SET", redisKey(norm), JSON.stringify(trimmed), "EX", 180 * 86400]]),
        signal: AbortSignal.timeout(4000),
      });
      return res.ok;
    } catch {
      return false;
    }
  }
  memoryWatches.set(norm, trimmed);
  return true;
}

/** Tests only. */
export function resetPriceWatchesMemory(): void {
  memoryWatches.clear();
}

/**
 * Lightweight sweep over Pro accounts' saved price watches.
 * Polls free Travelpayouts Data API for flight watches when configured; hotel
 * watches remain link-ready ("Opens Booking.com") without any paid API calls.
 */
export async function runProPriceDropSweep(
  env?: EnvMap,
): Promise<{ checked: number; alerts: PriceDropAlert[] }> {
  const proAccounts = getProAccounts(env);
  if (proAccounts.size === 0 || !proTravelpayoutsConfigured(env)) {
    return { checked: 0, alerts: [] };
  }

  let checked = 0;
  const alerts: PriceDropAlert[] = [];
  const today = new Date().toISOString().slice(0, 10);

  for (const email of proAccounts) {
    if (checked >= MAX_WATCHES_PER_SWEEP) break;
    const watches = await listPriceWatches(email, env);
    if (watches.length === 0) continue;
    let dirty = false;

    for (const watch of watches) {
      if (checked >= MAX_WATCHES_PER_SWEEP) break;
      if (watch.kind !== "flight" || !watch.origin || watch.departDate < today) continue;
      checked += 1;
      const res = await searchProTravelpayoutsFlights(
        {
          origin: watch.origin,
          destination: watch.destination,
          departDate: watch.departDate,
          returnDate: watch.returnDate,
          currency: watch.currency,
        },
        { env },
      );
      if (!res.ok || res.flights.length === 0) continue;
      const best = res.flights.reduce((a, b) => (a.price <= b.price ? a : b));
      const nowIso = new Date().toISOString();
      const alert = evaluatePriceDrop(watch, best.price, nowIso, {
        partnerUrl: best.bookUrl || watch.partnerUrl,
        partnerLabel: best.bookUrl ? "Opens Aviasales" : watch.partnerLabel,
      });
      watch.lastPrice = best.price;
      watch.lowestPrice = watch.lowestPrice !== undefined ? Math.min(watch.lowestPrice, best.price) : best.price;
      watch.lastCheckedAt = nowIso;
      dirty = true;
      if (alert) alerts.push(alert);
    }

    if (dirty) await savePriceWatches(email, watches, env);
  }

  return { checked, alerts };
}
