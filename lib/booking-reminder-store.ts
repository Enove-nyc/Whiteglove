import { randomUUID } from "node:crypto";
import type { BookingDetails, BookingReminderType } from "@/lib/booking-reminder";
import { sendBookingReminderEmail } from "@/lib/email";

export type BookingReminder = {
  id: string;
  itineraryId: string;
  to: string;
  kind: BookingReminderType;
  details: string;
  local: string;
  zone: string;
  due: number;
  status: "scheduled" | "sending" | "accepted" | "failed" | "cancelled";
  attempts: number;
  claim?: string;
};

const keys = ["white-glove:booking-reminders", "white-glove:booking-reminder-queue"];

async function redis<T>(command: (string | number)[]): Promise<T> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error("Booking reminder storage is unavailable.");
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Booking reminder storage is unavailable.");
  const body = await response.json() as { result: T; error?: string };
  if (body.error) throw new Error("Booking reminder storage rejected the request.");
  return body.result;
}

function atomic<T>(script: string, ...args: (string | number)[]) {
  return redis<T>(["EVAL", script, keys.length, ...keys, ...args]);
}

export async function listBookingReminders() {
  const values = await redis<string[]>(["HVALS", keys[0]]);
  return values.map(value => JSON.parse(value) as BookingReminder).sort((a, b) => a.due - b.due);
}

export async function scheduleBookingReminder(input: Omit<BookingReminder, "id" | "status" | "attempts" | "claim">) {
  const job = { ...input, id: randomUUID(), status: "scheduled", attempts: 0 };
  return atomic<number>(`
    for _, raw in ipairs(redis.call('HVALS', KEYS[1])) do
      local job = cjson.decode(raw)
      if job.itineraryId == ARGV[4] and job.to == ARGV[5] and job.kind == ARGV[6]
        and job.due == tonumber(ARGV[2]) and job.status ~= 'cancelled' and job.status ~= 'failed' then
        return 0
      end
    end
    redis.call('HSET', KEYS[1], ARGV[1], ARGV[3])
    redis.call('ZADD', KEYS[2], ARGV[2], ARGV[1])
    return 1
  `, job.id, job.due, JSON.stringify(job), job.itineraryId, job.to, job.kind);
}

export function cancelBookingReminder(id: string) {
  return atomic<number>(`
    local raw = redis.call('HGET', KEYS[1], ARGV[1])
    if not raw then return 0 end
    local job = cjson.decode(raw)
    if job.status ~= 'scheduled' then return 0 end
    job.status = 'cancelled'
    redis.call('HSET', KEYS[1], ARGV[1], cjson.encode(job))
    redis.call('ZREM', KEYS[2], ARGV[1])
    return 1
  `, id);
}

export async function runBookingReminders() {
  const now = Date.now();
  const ids = await redis<string[]>(["ZRANGEBYSCORE", keys[1], "-inf", now, "LIMIT", 0, 8]);
  if (!ids.length) return 0;
  const { listFlightItineraries } = await import("@/lib/flight-itinerary-store");
  const itineraries = await listFlightItineraries(true);
  let accepted = 0;
  for (const id of ids) {
    const claim = randomUUID();
    const raw = await atomic<string | null>(`
      local score = redis.call('ZSCORE', KEYS[2], ARGV[1])
      if not score or tonumber(score) > tonumber(ARGV[2]) then return nil end
      local job = cjson.decode(redis.call('HGET', KEYS[1], ARGV[1]))
      if tonumber(ARGV[2]) - job.due >= 7200000 or job.attempts >= 3 then
        job.status = 'failed'
        redis.call('HSET', KEYS[1], ARGV[1], cjson.encode(job))
        redis.call('ZREM', KEYS[2], ARGV[1])
        return nil
      end
      job.status = 'sending'
      job.claim = ARGV[3]
      job.attempts = job.attempts + 1
      redis.call('HSET', KEYS[1], ARGV[1], cjson.encode(job))
      redis.call('ZADD', KEYS[2], tonumber(ARGV[2]) + 120000, ARGV[1])
      return cjson.encode(job)
    `, id, Date.now(), claim);
    if (!raw) continue;
    const job = JSON.parse(raw) as BookingReminder;
    const itinerary = itineraries.find(item => item.id === job.itineraryId);
    const result = itinerary ? await sendBookingReminderEmail(job, itinerary.shareId) : null;
    const retry = result && !result.ok && (!result.status || result.status === 409 || result.status === 429 || result.status >= 500) && job.attempts < 3;
    const status = result?.ok ? "accepted" : retry ? "scheduled" : itinerary ? "failed" : "cancelled";
    await atomic<number>(`
      local job = cjson.decode(redis.call('HGET', KEYS[1], ARGV[1]))
      if job.claim ~= ARGV[2] then return 0 end
      job.status = ARGV[3]
      job.claim = nil
      redis.call('HSET', KEYS[1], ARGV[1], cjson.encode(job))
      if ARGV[3] == 'scheduled' then
        redis.call('ZADD', KEYS[2], ARGV[4], ARGV[1])
      else
        redis.call('ZREM', KEYS[2], ARGV[1])
      end
      return 1
    `, id, claim, status, Date.now() + 20 * 60_000);
    if (result?.ok) accepted++;
  }
  return accepted;
}

const DETAILS_KEY = "white-glove:itinerary-booking-details";

export async function listBookingDetails() {
  const rows = await redis<string[] | Record<string, string>>(["HGETALL", DETAILS_KEY]);
  const entries: [string, string][] = Array.isArray(rows) ? [] : Object.entries(rows);
  if (Array.isArray(rows)) {
    for (let index = 0; index < rows.length; index += 2) entries.push([rows[index], rows[index + 1]]);
  }
  return Object.fromEntries(entries.map(([id, value]) => [id, JSON.parse(value) as BookingDetails]));
}

export async function saveBookingDetails(itineraryId: string, details: BookingDetails) {
  await redis<number>(["HSET", DETAILS_KEY, itineraryId, JSON.stringify(details)]);
}

export async function removeBookingDetails(itineraryId: string) {
  await redis<number>(["HDEL", DETAILS_KEY, itineraryId]);
}

export async function getTravelerInstructions(itineraryId: string): Promise<string> {
  const raw = await redis<string | null>(["HGET", DETAILS_KEY, itineraryId]);
  if (!raw) return "";
  const details = JSON.parse(raw) as Partial<BookingDetails>;
  return details.travelerInstructions ?? "";
}
