// Driving times for the itinerary planner.
//
// /api/route-times asks OpenRouteService. The times are road estimates without
// live traffic. This module is the browser side: it hands over the chains of
// coordinates and reports back what came home.

export type RoadTimeSource = "ors";

export type RoadTimeResult = {
  /** Minutes per leg, keyed "fromCoords>toCoords". */
  times: Record<string, number>;
  /** Which engine produced each leg. */
  sources: Record<string, RoadTimeSource>;
  /** The engine that answered for this run, if any. */
  engine: RoadTimeSource | null;
  /** True when at least one chain could not be routed at all. */
  partial: boolean;
};

/** Stable key for one leg, so a cached time survives reordering. */
export function legKey(from?: string, to?: string): string {
  return `${(from ?? "").trim()}>${(to ?? "").trim()}`;
}

const EMPTY: RoadTimeResult = { times: {}, sources: {}, engine: null, partial: false };

/**
 * Road times for several chains, one per day. Chains whose every leg is already
 * known are not sent. Never throws — if routing is unreachable the planner
 * falls back to its own estimate and says so.
 */
export async function fetchRoadTimes(
  chains: string[][],
  cached: Record<string, number> = {},
  date?: string,
): Promise<RoadTimeResult> {
  const wanted = chains.filter(
    (chain) => chain.length >= 2 && !chain.slice(1).every((to, i) => cached[legKey(chain[i], to)] !== undefined),
  );
  if (!wanted.length) return EMPTY;
  try {
    const res = await fetch("/api/route-times", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chains: wanted, date }),
    });
    if (!res.ok) return { ...EMPTY, partial: true };
    const data = (await res.json()) as Partial<RoadTimeResult>;
    return {
      times: data.times ?? {},
      sources: data.sources ?? {},
      engine: data.engine ?? null,
      partial: Boolean(data.partial),
    };
  } catch {
    return { ...EMPTY, partial: true };
  }
}
