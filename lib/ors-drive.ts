/**
 * Driving times from OpenRouteService.
 * The key is read from WGI_CONFIG through getWgiSetting("ORS_API_KEY").
 * Results are cached per isolate and in Redis for 7 days, keyed by coordinates rounded to 4 decimals.
 * A missing key, 429, or any ORS error returns null so the caller can keep the existing no-time behavior.
 */
import { getWgiSetting } from "./wgi-config";

export type LatLng = { lat: number; lng: number };

const ORS_DIRECTIONS = "https://api.heigit.org/openrouteservice/v2/directions/driving-car/json";
const TTL_SECONDS = 7 * 24 * 60 * 60;
const memory = new Map<string, { minutes: number[]; at: number }>();

function round4(n: number): string {
  return (Math.round(n * 10000) / 10000).toFixed(4);
}

export function orsCacheKey(chain: LatLng[]): string {
  return "drive:ors:" + chain.map((p) => round4(p.lat) + "," + round4(p.lng)).join(";");
}

function memoryGet(key: string): number[] | null {
  const hit = memory.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > TTL_SECONDS * 1000) {
    memory.delete(key);
    return null;
  }
  return hit.minutes;
}

async function redisCommand(command: (string | number)[]): Promise<unknown> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify(command),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { result?: unknown };
    return data.result ?? null;
  } catch {
    return null;
  }
}

async function redisGet(key: string): Promise<number[] | null> {
  const raw = await redisCommand(["GET", key]);
  if (typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.some((n) => typeof n !== "number")) return null;
    return parsed as number[];
  } catch {
    return null;
  }
}

async function redisSet(key: string, minutes: number[]): Promise<void> {
  await redisCommand(["SET", key, JSON.stringify(minutes), "EX", TTL_SECONDS]);
}

export type OrsCacheStatus = "memory" | "redis" | "miss";

export async function orsChain(chain: LatLng[], signal?: AbortSignal): Promise<number[] | null> {
  return (await orsChainCached(chain, signal)).minutes;
}

export async function orsChainCached(chain: LatLng[], signal?: AbortSignal): Promise<{ minutes: number[] | null; cache: OrsCacheStatus }> {
  const key = orsCacheKey(chain);
  const local = memoryGet(key);
  if (local && local.length === chain.length - 1) return { minutes: local, cache: "memory" };
  const stored = await redisGet(key);
  if (stored && stored.length === chain.length - 1) {
    memory.set(key, { minutes: stored, at: Date.now() });
    return { minutes: stored, cache: "redis" };
  }
  const apiKey = getWgiSetting("ORS_API_KEY")?.trim();
  if (!apiKey) return { minutes: null, cache: "miss" };
  try {
    const res = await fetch(ORS_DIRECTIONS, {
      method: "POST",
      signal,
      headers: { authorization: apiKey, "content-type": "application/json" },
      body: JSON.stringify({ coordinates: chain.map((p) => [p.lng, p.lat]) }),
    });
    if (!res.ok) return { minutes: null, cache: "miss" };
    const data = (await res.json()) as { routes?: Array<{ segments?: Array<{ duration?: number }> }> };
    const segments = data.routes?.[0]?.segments;
    if (!segments || segments.length !== chain.length - 1) return { minutes: null, cache: "miss" };
    const minutes: number[] = [];
    for (const segment of segments) {
      if (typeof segment.duration !== "number") return { minutes: null, cache: "miss" };
      minutes.push(segment.duration / 60);
    }
    memory.set(key, { minutes, at: Date.now() });
    await redisSet(key, minutes);
    return { minutes, cache: "miss" };
  } catch {
    return { minutes: null, cache: "miss" };
  }
}
