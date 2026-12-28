/**
 * How the traveler gets to a stop, from the same words the website uses.
 * Car means a driving estimate. Transfer and flight are reserved for legs that
 * name them; the stop text itself uses ferry, train, walk, or car.
 */
export type TravelMethod = "walk" | "ferry" | "train" | "car" | "transfer" | "flight" | "unknown";

export function travelMethodOf(stop: { name?: string; notes?: string; address?: string }): TravelMethod {
  const text = `${stop.name ?? ""} ${stop.notes ?? ""} ${stop.address ?? ""}`;
  if (/ferry|boat|water taxi/i.test(text)) return "ferry";
  if (/train|funicular/i.test(text)) return "train";
  if (/walk|on foot/i.test(text)) return "walk";
  if (/transfer/i.test(text)) return "transfer";
  return "car";
}

export function travelMethodPhrase(method: TravelMethod): string {
  if (method === "ferry") return "by ferry";
  if (method === "train") return "by train";
  if (method === "walk") return "walking";
  if (method === "transfer") return "by transfer";
  if (method === "flight") return "by flight";
  if (method === "unknown") return "travel";
  return "driving estimate";
}
