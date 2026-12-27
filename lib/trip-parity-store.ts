/**
 * App 2.1.19 server parity (G15, F-056).
 * - Activity suggestions travelers send on a trip: list wgi:trip-suggestions:<group>, newest first, JSON per entry.
 * - Empty days a traveler removed from their own view (Undo restores): set wgi:hidden-days:<group>:<memberId>.
 * Both live in the same Upstash store as the trip chat and packing list. No emails are stored.
 */
import { randomUUID } from "node:crypto";
import { rcmd, rpipe } from "@/lib/traveler-identity";

const TTL_SECONDS = 400 * 24 * 3600;
export const SUGGESTIONS_MAX = 200;
export const SUGGESTION_LIMITS = { title: 120, place: 200, note: 1000 } as const;

export type TripSuggestion = {
  id: string;
  title: string;
  dayDate?: string;
  time?: string;
  place?: string;
  note?: string;
  createdAt: string;
  /** The trip member who suggested it (a member id, never an email). */
  memberId: string;
  by?: string;
  scope?: "only-me" | "group";
  status?: "pending" | "approved" | "declined";
};

export type SuggestionDraft = { title: string; dayDate?: string; time?: string; place?: string; note?: string; scope?: "only-me" | "group" };

const suggestionsKey = (group: string) => `wgi:trip-suggestions:${group}`;
const hiddenKey = (group: string, memberId: string) => `wgi:hidden-days:${group}:${memberId}`;

const cleanText = (value: unknown, max: number): string | undefined | null => {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") return null;
  const clean = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (!clean) return undefined;
  return clean.length > max ? null : clean;
};

export const isIsoDate = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + "T00:00:00Z")) && new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v;

/** Reads { title, dayDate?, time?, place?, note? }; null when anything is malformed. */
export function readSuggestionDraft(body: Record<string, unknown>): SuggestionDraft | null {
  const title = cleanText(body.title, SUGGESTION_LIMITS.title);
  if (!title) return null;
  const place = cleanText(body.place, SUGGESTION_LIMITS.place);
  const note = cleanText(body.note, SUGGESTION_LIMITS.note);
  if (place === null || note === null) return null;
  let dayDate: string | undefined;
  if (body.dayDate !== undefined && body.dayDate !== null && body.dayDate !== "") {
    if (!isIsoDate(body.dayDate)) return null;
    dayDate = body.dayDate;
  }
  let time: string | undefined;
  if (body.time !== undefined && body.time !== null && body.time !== "") {
    if (typeof body.time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(body.time.trim())) return null;
    time = body.time.trim();
  }
  const out: SuggestionDraft = { title };
  if (dayDate) out.dayDate = dayDate;
  if (time) out.time = time;
  if (place) out.place = place;
  if (note) out.note = note;
  if (body.scope === "only-me" || body.scope === "group") out.scope = body.scope;
  return out;
}

export async function addSuggestion(group: string, member: { id: string; name: string }, draft: SuggestionDraft): Promise<TripSuggestion> {
  const item: TripSuggestion = { id: randomUUID(), ...draft, scope: draft.scope ?? "group", status: "pending", createdAt: new Date().toISOString(), memberId: member.id, ...(member.name ? { by: member.name } : {}) };
  const key = suggestionsKey(group);
  await rpipe([["LPUSH", key, JSON.stringify(item)], ["LTRIM", key, 0, SUGGESTIONS_MAX - 1], ["EXPIRE", key, TTL_SECONDS]]);
  return item;
}


export async function deleteSuggestion(group: string, id: string): Promise<TripSuggestion | null> {
  const key = suggestionsKey(group);
  const raw = await rcmd<unknown>(["LRANGE", key, 0, SUGGESTIONS_MAX - 1]);
  if (!Array.isArray(raw)) return null;
  for (const row of raw) {
    if (typeof row !== "string") continue;
    try {
      const v = JSON.parse(row) as TripSuggestion;
      if (v && v.id === id) {
        await rcmd(["LREM", key, 1, row]);
        return v;
      }
    } catch { /* skip a damaged row */ }
  }
  return null;
}

export async function readSuggestions(group: string): Promise<TripSuggestion[]> {
  const raw = await rcmd<unknown>(["LRANGE", suggestionsKey(group), 0, SUGGESTIONS_MAX - 1]);
  if (!Array.isArray(raw)) return [];
  const out: TripSuggestion[] = [];
  for (const row of raw) {
    try {
      const v = typeof row === "string" ? JSON.parse(row) : null;
      if (v && typeof v.id === "string" && typeof v.title === "string" && typeof v.createdAt === "string") out.push(v as TripSuggestion);
    } catch { /* skip a damaged row */ }
  }
  return out;
}

export async function hideDay(group: string, memberId: string, day: string): Promise<void> {
  const key = hiddenKey(group, memberId);
  await rpipe([["SADD", key, day], ["EXPIRE", key, TTL_SECONDS]]);
}

export async function restoreDay(group: string, memberId: string, day: string): Promise<void> {
  await rcmd(["SREM", hiddenKey(group, memberId), day]);
}

export async function readHiddenDays(group: string, memberId: string): Promise<string[]> {
  const raw = await rcmd<unknown>(["SMEMBERS", hiddenKey(group, memberId)]);
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string").sort() : [];
}

export async function setSuggestionStatus(group: string, id: string, status: "approved" | "declined"): Promise<TripSuggestion | null> {
  const key = suggestionsKey(group);
  const raw = await rcmd<unknown>(["LRANGE", key, 0, SUGGESTIONS_MAX - 1]);
  if (!Array.isArray(raw)) return null;
  for (let i = 0; i < raw.length; i += 1) {
    const row = raw[i];
    if (typeof row !== "string") continue;
    try {
      const v = JSON.parse(row) as TripSuggestion;
      if (v?.id !== id) continue;
      const next = { ...v, status };
      await rcmd(["LSET", key, i, JSON.stringify(next)]);
      return next;
    } catch { /* skip */ }
  }
  return null;
}
