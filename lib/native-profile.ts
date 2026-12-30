import { getAccountData, withTrips } from "@/lib/account-core";
import {
  asMeal,
  asSeat,
  readTravelerProfile,
  writeTravelerProfile,
  type TravelerMeal,
  type TravelerPref,
  type TravelerSeat,
} from "@/lib/traveler-profile-store";

export type NativeProfile = {
  homeCity: string;
  homeAirport: string;
  travelers: TravelerPref[];
};

const IATA = /^[A-Z]{3}$/;

/** Traveler ids on trips this account owns, plus this sign-in's own traveler id. */
export async function travelerIdsForAccount(email: string, ownTravelerId: string | null): Promise<Set<string>> {
  const ids = new Set<string>();
  const data = await getAccountData(email);
  for (const trip of withTrips(data).trips) {
    for (const traveler of trip.itinerary?.travelers ?? []) {
      if (traveler?.id) ids.add(String(traveler.id));
    }
  }
  if (ownTravelerId) ids.add(ownTravelerId);
  return ids;
}

function prefFor(id: string, stored: TravelerPref[], seat: string, meal: string): TravelerPref {
  const row = stored.find((item) => item.id === id);
  return {
    id,
    seat: row?.seat ?? asSeat(seat) ?? "no-preference",
    meal: row?.meal ?? asMeal(meal) ?? "no-preference",
  };
}

export async function readNativeProfile(email: string, ownTravelerId: string | null): Promise<NativeProfile> {
  const profile = await readTravelerProfile(email);
  const ids = [...await travelerIdsForAccount(email, ownTravelerId)];
  const travelers = ids.map((id) => prefFor(id, profile.travelers, profile.seat, profile.meal));
  return { homeCity: profile.homeCity, homeAirport: profile.homeAirport, travelers };
}

export function parseNativeProfile(body: unknown, allowed: Set<string>): { ok: true; value: NativeProfile } | { ok: false } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false };
  const input = body as { homeCity?: unknown; homeAirport?: unknown; travelers?: unknown };
  if (typeof input.homeCity !== "string") return { ok: false };
  if (typeof input.homeAirport !== "string") return { ok: false };
  const homeAirport = input.homeAirport.trim().toUpperCase();
  if (homeAirport && !IATA.test(homeAirport)) return { ok: false };
  if (!Array.isArray(input.travelers)) return { ok: false };
  const travelers: TravelerPref[] = [];
  const seen = new Set<string>();
  for (const row of input.travelers) {
    if (!row || typeof row !== "object") return { ok: false };
    const id = typeof (row as TravelerPref).id === "string" ? (row as TravelerPref).id.trim() : "";
    const seat = asSeat((row as TravelerPref).seat);
    const meal = asMeal((row as TravelerPref).meal);
    if (!id || !allowed.has(id) || !seat || !meal || seen.has(id)) return { ok: false };
    // Native enums are exact. Legacy website blanks are not accepted on this route.
    if ((row as TravelerPref).seat !== seat || (row as TravelerPref).meal !== meal) return { ok: false };
    seen.add(id);
    travelers.push({ id, seat: seat as TravelerSeat, meal: meal as TravelerMeal });
  }
  return { ok: true, value: { homeCity: input.homeCity.trim().slice(0, 80), homeAirport, travelers } };
}

export async function writeNativeProfile(email: string, ownTravelerId: string | null, incoming: NativeProfile): Promise<NativeProfile> {
  const stored = await readTravelerProfile(email);
  const byId = new Map(stored.travelers.map((row) => [row.id, row]));
  for (const row of incoming.travelers) byId.set(row.id, row);
  const mine = incoming.travelers.find((row) => row.id === ownTravelerId) ?? incoming.travelers[0];
  await writeTravelerProfile(email, {
    homeCity: incoming.homeCity,
    homeAirport: incoming.homeAirport,
    travelers: [...byId.values()],
    ...(mine ? { seat: mine.seat, meal: mine.meal } : {}),
  });
  return readNativeProfile(email, ownTravelerId);
}
