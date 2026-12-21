/**
 * A traveler's own packing checklist on a trip, kept on the server so the website and the travel app show the same ticks
 * and personal items. Upstash (the store the trip chat already uses).
 * - Starter ticks: hash wgi:packing:<group>:<memberId>, field = item id, value = "1:<ms>" or "0:<ms>".
 * - Personal items: hash wgi:packing-custom:<group>:<memberId>, field = id ("u…"), value = JSON { id, label, checked, updatedAt }.
 * Last write wins per item, by its timestamp.
 */
import { randomBytes } from "node:crypto";
import { PACKING_BASICS } from "@/data/packing-basics";
import { rcmd, rpipe } from "@/lib/traveler-identity";

export const PACKING_ITEM_IDS: ReadonlySet<string> = new Set(PACKING_BASICS.map((item) => item.id));
export const PACKING_MAX_CHANGES = 60;
export const PACKING_MAX_CUSTOM = 100;
export const PACKING_CUSTOM_LABEL_MAX = 60;
export const CUSTOM_PACKING_ID_RE = /^u[a-z0-9]{1,24}$/;
/** A tick may not claim to be from more than five minutes in the future (clock skew), so it cannot block later ticks. */
const FUTURE_SLACK_MS = 5 * 60 * 1000;
const TTL_SECONDS = 400 * 24 * 3600;

export type PackingTick = { checked: boolean; at: number };
export type PackingState = Record<string, PackingTick>;
export type PackingChange = { id: string; checked: boolean; at: number };
export type CustomPackingItem = { id: string; label: string; checked: boolean; updatedAt: number };
export type CustomMutationResult =
  | { ok: true; item?: CustomPackingItem; customItems: CustomPackingItem[] }
  | { ok: false; status: number; code: string; error: string };

const key = (group: string, memberId: string) => `wgi:packing:${group}:${memberId}`;
const customKey = (group: string, memberId: string) => `wgi:packing-custom:${group}:${memberId}`;

export function parseTick(value: unknown): PackingTick | null {
  const m = typeof value === "string" ? /^([01]):(\d{1,15})$/.exec(value) : null;
  return m ? { checked: m[1] === "1", at: Number(m[2]) } : null;
}

/** Clean a personal packing item label; null when empty or over 60 characters after trimming. */
export function cleanCustomLabel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (!clean || clean.length > PACKING_CUSTOM_LABEL_MAX) return null;
  return clean;
}

/** Clamp an optional client timestamp to at most 5 minutes ahead of now; null when malformed. */
export function parsePackingTimestamp(value: unknown, now = Date.now()): number | undefined | null {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 1_600_000_000_000) return null;
  return Math.min(Math.floor(value), now + FUTURE_SLACK_MS);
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

function parseCustomItem(rawId: string, rawVal: unknown): CustomPackingItem | null {
  if (!CUSTOM_PACKING_ID_RE.test(rawId) || typeof rawVal !== "string") return null;
  try {
    const obj = JSON.parse(rawVal) as Partial<CustomPackingItem>;
    const label = cleanCustomLabel(obj?.label);
    if (!label || typeof obj?.checked !== "boolean" || typeof obj?.updatedAt !== "number" || !Number.isFinite(obj.updatedAt)) return null;
    return { id: rawId, label, checked: obj.checked, updatedAt: Math.floor(obj.updatedAt) };
  } catch { return null; }
}

function toCustomItems(raw: unknown): CustomPackingItem[] {
  const out: CustomPackingItem[] = [];
  if (Array.isArray(raw)) for (let i = 0; i + 1 < raw.length; i += 2) {
    const item = parseCustomItem(String(raw[i]), raw[i + 1]);
    if (item) out.push(item);
  } else if (raw && typeof raw === "object") for (const [id, v] of Object.entries(raw)) {
    const item = parseCustomItem(id, v);
    if (item) out.push(item);
  }
  return out.sort((a, b) => a.id.localeCompare(b.id)).slice(0, PACKING_MAX_CUSTOM);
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

export async function readCustomPacking(group: string, memberId: string): Promise<CustomPackingItem[]> {
  return toCustomItems(await rcmd<unknown>(["HGETALL", customKey(group, memberId)]));
}

export async function addCustomPacking(
  group: string,
  memberId: string,
  label: unknown,
  opts?: { id?: unknown; updatedAt?: unknown; now?: number },
): Promise<CustomMutationResult> {
  const now = opts?.now ?? Date.now();
  const clean = cleanCustomLabel(label);
  if (!clean) return { ok: false, status: 400, code: "bad_request", error: "Enter a packing item between 1 and 60 characters." };
  const ts = parsePackingTimestamp(opts?.updatedAt, now);
  if (ts === null) return { ok: false, status: 400, code: "bad_request", error: "Invalid timestamp." };
  const current = await readCustomPacking(group, memberId);
  if (current.length >= PACKING_MAX_CUSTOM) return { ok: false, status: 400, code: "limit_reached", error: "You can add up to 100 of your own packing items." };
  let id: string;
  if (opts?.id !== undefined) {
    if (typeof opts.id !== "string" || !CUSTOM_PACKING_ID_RE.test(opts.id)) return { ok: false, status: 400, code: "bad_request", error: "Invalid item id." };
    id = opts.id;
  } else {
    id = "u" + now.toString(36) + randomBytes(3).toString("hex");
  }
  const existing = current.find((x) => x.id === id);
  if (existing) return { ok: true, item: existing, customItems: current };
  const item: CustomPackingItem = { id, label: clean, checked: false, updatedAt: ts ?? now };
  await rpipe([["HSET", customKey(group, memberId), item.id, JSON.stringify(item)], ["EXPIRE", customKey(group, memberId), TTL_SECONDS]]);
  return { ok: true, item, customItems: [...current, item].sort((a, b) => a.id.localeCompare(b.id)) };
}

export async function renameCustomPacking(
  group: string,
  memberId: string,
  id: unknown,
  label: unknown,
  updatedAt?: unknown,
  now = Date.now(),
): Promise<CustomMutationResult> {
  if (typeof id !== "string" || !CUSTOM_PACKING_ID_RE.test(id)) return { ok: false, status: 400, code: "bad_request", error: "Choose a packing item to rename." };
  const clean = cleanCustomLabel(label);
  if (!clean) return { ok: false, status: 400, code: "bad_request", error: "Enter a packing item between 1 and 60 characters." };
  const ts = parsePackingTimestamp(updatedAt, now);
  if (ts === null) return { ok: false, status: 400, code: "bad_request", error: "Invalid timestamp." };
  const current = await readCustomPacking(group, memberId);
  const existing = current.find((x) => x.id === id);
  if (!existing) return { ok: false, status: 404, code: "not_found", error: "That packing item was not found." };
  if (ts !== undefined && ts < existing.updatedAt) return { ok: true, item: existing, customItems: current };
  const item: CustomPackingItem = { ...existing, label: clean, updatedAt: ts ?? Math.max(now, existing.updatedAt + 1) };
  await rpipe([["HSET", customKey(group, memberId), item.id, JSON.stringify(item)], ["EXPIRE", customKey(group, memberId), TTL_SECONDS]]);
  return { ok: true, item, customItems: current.map((x) => (x.id === id ? item : x)) };
}

export async function toggleCustomPacking(
  group: string,
  memberId: string,
  id: unknown,
  checked: unknown,
  updatedAt?: unknown,
  now = Date.now(),
): Promise<CustomMutationResult> {
  if (typeof id !== "string" || !CUSTOM_PACKING_ID_RE.test(id) || typeof checked !== "boolean") {
    return { ok: false, status: 400, code: "bad_request", error: "Provide an item id and checked state." };
  }
  const ts = parsePackingTimestamp(updatedAt, now);
  if (ts === null) return { ok: false, status: 400, code: "bad_request", error: "Invalid timestamp." };
  const current = await readCustomPacking(group, memberId);
  const existing = current.find((x) => x.id === id);
  if (!existing) return { ok: false, status: 404, code: "not_found", error: "That packing item was not found." };
  if (ts !== undefined && ts < existing.updatedAt) return { ok: true, item: existing, customItems: current };
  const item: CustomPackingItem = { ...existing, checked, updatedAt: ts ?? Math.max(now, existing.updatedAt + 1) };
  await rpipe([["HSET", customKey(group, memberId), item.id, JSON.stringify(item)], ["EXPIRE", customKey(group, memberId), TTL_SECONDS]]);
  return { ok: true, item, customItems: current.map((x) => (x.id === id ? item : x)) };
}

export async function deleteCustomPacking(
  group: string,
  memberId: string,
  id: unknown,
  updatedAt?: unknown,
  now = Date.now(),
): Promise<CustomMutationResult> {
  if (typeof id !== "string" || !CUSTOM_PACKING_ID_RE.test(id)) return { ok: false, status: 400, code: "bad_request", error: "Choose a packing item to delete." };
  const ts = parsePackingTimestamp(updatedAt, now);
  if (ts === null) return { ok: false, status: 400, code: "bad_request", error: "Invalid timestamp." };
  const current = await readCustomPacking(group, memberId);
  const existing = current.find((x) => x.id === id);
  if (!existing) return { ok: false, status: 404, code: "not_found", error: "That packing item was not found." };
  if (ts !== undefined && ts < existing.updatedAt) return { ok: true, item: existing, customItems: current };
  await rcmd(["HDEL", customKey(group, memberId), id]);
  return { ok: true, customItems: current.filter((x) => x.id !== id) };
}

export function packingReply(state: PackingState, customItems: CustomPackingItem[] = []) {
  return {
    items: state,
    checked: Object.entries(state).filter(([, t]) => t.checked).map(([id]) => id),
    total: PACKING_ITEM_IDS.size,
    customItems,
  };
}

/** Delete one trip member's packing ticks. Used when that person deletes their data. Returns true when a stored list was removed. */
export async function deletePacking(group: string, memberId: string): Promise<boolean> {
  const removed = await rcmd<number>(["DEL", key(group, memberId)]);
  return Number(removed) > 0;
}
