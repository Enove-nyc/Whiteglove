/**
 * Where the owner's flight itineraries are kept.
 *
 * One JSON list under one key in the same private Upstash store as the site
 * notice and the rest of the owner-editable settings. It fails open the way
 * the eruvin store does: with no store connected, the list reads as empty and
 * a share link simply reports the itinerary is not available — never a crash.
 *
 * The customer-facing page finds an itinerary by reading the whole list and
 * matching its shareId. That is honest for the size of this — one owner
 * writing up the flights he sells — and needs no second key to keep in step
 * with the first.
 */

import { revalidatePath } from "next/cache";
import type { FlightItinerary } from "@/lib/flight-itinerary";

const KEY = "white-glove:flight-itineraries";

export function flightItineraryStoreAvailable(): boolean {
  return Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}

async function redis<T>(path: string, body?: string): Promise<T | null> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  try {
    const res = await fetch(`${url.replace(/\/$/, "")}/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${token}` },
      body,
      cache: "no-store",
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as { result?: T };
    return payload.result ?? null;
  } catch {
    return null;
  }
}

/** Never throws: an unreachable or unparseable store reads as no itineraries. */
async function read(strict = false): Promise<FlightItinerary[]> {
  const raw = await redis<string>(`get/${KEY}`);
  if (raw == null && strict) throw new Error("Could not read saved flight itineraries.");
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    if (Array.isArray(list)) return list as FlightItinerary[];
    throw new Error("Invalid itinerary data.");
  } catch (error) {
    if (strict) throw error;
    return [];
  }
}

/**
 * Every saved itinerary, newest first. Read straight rather than cached: this
 * is an owner-only screen and a share link the owner has just sent, so a stale
 * read here would show him the wrong thing at the one moment it matters.
 */
export async function listFlightItineraries(strict = false): Promise<FlightItinerary[]> {
  return read(strict);
}

/** One itinerary by its share address, or null if it is not there. */
export async function getFlightItineraryByShareId(shareId: string): Promise<FlightItinerary | null> {
  const id = shareId.trim();
  if (!id) return null;
  const list = await read();
  return list.find((item) => item.shareId === id) ?? null;
}

async function write(list: FlightItinerary[]): Promise<boolean> {
  if ((await redis(`set/${KEY}`, JSON.stringify(list))) === null) return false;
  revalidatePath("/admin/flight-itineraries");
  return true;
}

/** Save a new itinerary, newest first. False only when the store is unreachable. */
export async function addFlightItinerary(itinerary: FlightItinerary): Promise<boolean> {
  const list = await read();
  const next = [itinerary, ...list.filter((item) => item.id !== itinerary.id)];
  return write(next);
}

/** Remove one by id. Its share link stops working the moment this returns. */
export async function removeFlightItinerary(id: string): Promise<boolean> {
  const key = id.trim();
  if (!key) return false;
  const list = await read();
  const removed = list.find((item) => item.id === key);
  if (!(await write(list.filter((item) => item.id !== key)))) return false;
  if (removed) revalidatePath(`/f/${removed.shareId}`);
  return true;
}


/** Retain the existing share link and avoid overwriting a concurrent edit. */
export async function updateFlightItinerary(id: string, replacement: FlightItinerary): Promise<boolean> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return false;
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const raw = await redis<string>(`get/${KEY}`);
      if (!raw) return false;
      const list = JSON.parse(raw) as FlightItinerary[];
      const index = list.findIndex(item => item.id === id);
      if (index < 0) return false;
      const current = list[index];
      list[index] = { ...current, title: replacement.title, passengers: replacement.passengers,
        reference: replacement.reference, notes: replacement.notes, legs: replacement.legs };
      const script = "if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end; redis.call('SET', KEYS[1], ARGV[2]); return 1";
      const response = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify(["EVAL", script, 1, KEY, raw, JSON.stringify(list)]),
      });
      if (!response.ok) return false;
      const { result } = await response.json() as { result: number };
      if (result !== 1) continue;
      revalidatePath("/admin/flight-itineraries");
      revalidatePath(`/f/${current.shareId}`);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}
