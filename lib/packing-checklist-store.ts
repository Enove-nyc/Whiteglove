/**
 * A traveler's own packing checklist on a trip, kept on the server so the website and the travel app show the same ticks.
 * Upstash (the store the trip chat already uses). One hash per trip member: field = item id, value = "1:<ms>" or "0:<ms>"
 * (checked, and when that tick was made). Last write wins per item, by its timestamp.
 */
import { PACKING_BASICS } from "@/data/packing-basics";
import { rcmd, rpipe } from "@/lib/traveler-identity";

export const PACKING_ITEM_IDS: ReadonlySet<string> = new Set(PACKING_BASICS.map((item) => item.id));
export const PACKING_MAX_CHANGES = 60;
/** A tick may not claim to be from more than five minutes in the future (clock skew), so it cannot block later ticks. */
const FUTURE_SLACK_MS = 5 * 60 * 1000;
const TTL_SECONDS = 400 * 24 * 3600;

export type PackingTick = { checked: boolean; at: number };
export type PackingState = Record<string, PackingTick>;
export type PackingChange = { id: string; checked: boolean; at: number };

const key = (group: string, memberId: string) => `wgi:packing:${group}:${memberId}`;

export function parseTick(value: unknown): PackingTick | null {
  const m = typeof value === "string" ? /^([01]):(\d{1,15})$/.exec(value) : null;
  return m ? { checked: m[1] === "1", at: Number(m[2]) } : null;
}

/** Read the body's changes; null when anything in it is not a known item, a boolean and a time. */
export function readChanges(value: unknown, now = Date.now()): PackingChange[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > PACKING_MAX_CHANGES) return null;
  const out: PackingChange[] = [];
  for (const row of value) {
    if (!row || typeof row !== "object") return null;
    const { id, checked, at } = row as Record<string, unknown>;
    if (typeof id !== "string" || !PACKING_ITEM_IDS.has(id) || typeof checked !== "boolean") return null;
    if (typeof at !== "number" || !Number.isFinite(at) || at < 1_600_000_000_000) return null;
    out.push({ id, checked, at: Math.min(Math.floor(at), now + FUTURE_SLACK_MS) });
  }
  return out;
}

function toState(raw: unknown): PackingState {
  const state: PackingState = {};
  if (Array.isArray(raw)) for (let i = 0; i + 1 < raw.length; i += 2) {
    const id = String(raw[i]); const tick = parseTick(raw[i + 1]);
    if (tick && PACKING_ITEM_IDS.has(id)) state[id] = tick;
  } else if (raw && typeof raw === "object") for (const [id, v] of Object.entries(raw)) {
    const tick = parseTick(v); if (tick && PACKING_ITEM_IDS.has(id)) state[id] = tick;
  }
  return state;
}

/** Last write wins per item. Exported for the tests and the website's own merge. */
export function mergePacking(current: PackingState, changes: PackingChange[]): { state: PackingState; written: PackingChange[] } {
  const state = { ...current }; const written: PackingChange[] = [];
  for (const c of changes) {
    const had = state[c.id];
    if (!had || c.at > had.at) { state[c.id] = { checked: c.checked, at: c.at }; written.push(c); }
  }
  return { state, written };
}

export async function readPacking(group: string, memberId: string): Promise<PackingState> {
  return toState(await rcmd<unknown>(["HGETALL", key(group, memberId)]));
}

export async function writePacking(group: string, memberId: string, changes: PackingChange[]): Promise<PackingState> {
  const current = await readPacking(group, memberId);
  const { state, written } = mergePacking(current, changes);
  if (written.length) {
    const fields = written.flatMap((c) => [c.id, `${c.checked ? 1 : 0}:${c.at}`]);
    await rpipe([["HSET", key(group, memberId), ...fields], ["EXPIRE", key(group, memberId), TTL_SECONDS]]);
  }
  return state;
}

export function packingReply(state: PackingState) {
  return {
    items: state,
    checked: Object.entries(state).filter(([, t]) => t.checked).map(([id]) => id),
    total: PACKING_ITEM_IDS.size,
  };
}

/** Delete one trip member's packing ticks. Used when that person deletes their data. Returns true when a stored list was removed. */
export async function deletePacking(group: string, memberId: string): Promise<boolean> {
  const removed = await rcmd<number>(["DEL", key(group, memberId)]);
  return Number(removed) > 0;
}
