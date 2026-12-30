import { normalizeId, readJson, writeJson } from "@/lib/account-core";

export const TRAVELER_SEATS = ["no-preference", "window", "aisle"] as const;
export const TRAVELER_MEALS = ["no-preference", "kosher", "vegetarian", "vegan", "halal", "gluten-free", "child"] as const;
export type TravelerSeat = (typeof TRAVELER_SEATS)[number];
export type TravelerMeal = (typeof TRAVELER_MEALS)[number];
export type TravelerPref = { id: string; seat: TravelerSeat; meal: TravelerMeal };
export type TravelerLoyalty = { id: string; program: string; number: string };
export type TravelerProfile = {
  name: string;
  passportExpiry: string;
  loyalty: TravelerLoyalty[];
  homeCity: string;
  homeAirport: string;
  seat: string;
  meal: string;
  travelers: TravelerPref[];
};

const EMPTY: TravelerProfile = { name: "", passportExpiry: "", loyalty: [], homeCity: "", homeAirport: "", seat: "no-preference", meal: "no-preference", travelers: [] };

function key(email: string) {
  return "white-glove:traveler-profile:" + normalizeId(email);
}

export function asSeat(value: unknown): TravelerSeat | null {
  if (value === "" || value === "middle") return "no-preference";
  return typeof value === "string" && (TRAVELER_SEATS as readonly string[]).includes(value) ? value as TravelerSeat : null;
}

export function asMeal(value: unknown): TravelerMeal | null {
  if (value === "" || value === "regular") return "no-preference";
  return typeof value === "string" && (TRAVELER_MEALS as readonly string[]).includes(value) ? value as TravelerMeal : null;
}

function cleanTravelers(input: unknown): TravelerPref[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: TravelerPref[] = [];
  for (const row of input.slice(0, 40)) {
    if (!row || typeof row !== "object") continue;
    const id = typeof (row as TravelerPref).id === "string" ? (row as TravelerPref).id.trim().slice(0, 80) : "";
    const seat = asSeat((row as TravelerPref).seat);
    const meal = asMeal((row as TravelerPref).meal);
    if (!id || !seat || !meal || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, seat, meal });
  }
  return out;
}

function clean(input: Partial<TravelerProfile> | null | undefined): TravelerProfile {
  const name = typeof input?.name === "string" ? input.name.trim().slice(0, 80) : "";
  const passportExpiry = typeof input?.passportExpiry === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.passportExpiry) ? input.passportExpiry : "";
  const loyalty = Array.isArray(input?.loyalty) ? input.loyalty.slice(0, 12).map((row, i) => ({
    id: typeof row?.id === "string" && row.id ? row.id.slice(0, 40) : String(i + 1),
    program: typeof row?.program === "string" ? row.program.trim().slice(0, 60) : "",
    number: typeof row?.number === "string" ? row.number.trim().slice(0, 40) : "",
  })) : [];
  const homeCity = typeof input?.homeCity === "string" ? input.homeCity.trim().slice(0, 80) : "";
  const homeAirport = typeof input?.homeAirport === "string" ? input.homeAirport.trim().toUpperCase().slice(0, 8) : "";
  const seat = asSeat(input?.seat) ?? "no-preference";
  const meal = asMeal(input?.meal) ?? "no-preference";
  return { name, passportExpiry, loyalty, homeCity, homeAirport, seat, meal, travelers: cleanTravelers(input?.travelers) };
}

export async function readTravelerProfile(email: string): Promise<TravelerProfile> {
  const stored = await readJson<Partial<TravelerProfile>>(key(email)).catch(() => null);
  return stored ? clean(stored) : { ...EMPTY, loyalty: [], travelers: [] };
}

/** A field missing from the request keeps its stored value. A field sent as an explicit empty value clears it. */
export function mergeTravelerProfile(stored: TravelerProfile, incoming: Partial<TravelerProfile>): TravelerProfile {
  const next = clean(incoming);
  const has = (field: keyof TravelerProfile) => Object.prototype.hasOwnProperty.call(incoming, field);
  const loyalty = next.loyalty.filter((row) => row.program || row.number);
  return {
    name: has("name") ? next.name : stored.name,
    passportExpiry: has("passportExpiry") ? next.passportExpiry : stored.passportExpiry,
    loyalty: has("loyalty") ? loyalty : stored.loyalty,
    homeCity: has("homeCity") ? next.homeCity : stored.homeCity,
    homeAirport: has("homeAirport") ? next.homeAirport : stored.homeAirport,
    seat: has("seat") ? next.seat : stored.seat,
    meal: has("meal") ? next.meal : stored.meal,
    travelers: has("travelers") ? next.travelers : stored.travelers,
  };
}

export async function writeTravelerProfile(email: string, input: Partial<TravelerProfile>): Promise<TravelerProfile> {
  const stored = await readTravelerProfile(email);
  const profile = mergeTravelerProfile(stored, input);
  await writeJson(key(email), profile);
  return profile;
}

/**
 * The website profile has one seat and one meal. Saving those updates the
 * per-traveler rows the companion app reads, so both sides show the same choice.
 */
export async function applyWebsiteSeatMeal(email: string, input: Partial<TravelerProfile>): Promise<TravelerProfile> {
  const profile = await writeTravelerProfile(email, input);
  if (!Object.prototype.hasOwnProperty.call(input, "seat") && !Object.prototype.hasOwnProperty.call(input, "meal")) return profile;
  if (!profile.travelers.length) return profile;
  const seat = asSeat(profile.seat) ?? "no-preference";
  const meal = asMeal(profile.meal) ?? "no-preference";
  return writeTravelerProfile(email, {
    travelers: profile.travelers.map((row) => ({
      ...row,
      seat: Object.prototype.hasOwnProperty.call(input, "seat") ? seat : row.seat,
      meal: Object.prototype.hasOwnProperty.call(input, "meal") ? meal : row.meal,
    })),
  });
}
