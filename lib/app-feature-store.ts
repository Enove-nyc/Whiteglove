import { randomUUID } from "node:crypto";
import { rcmd, rpipe } from "@/lib/traveler-identity";

export type SavedBooking = {
  id: string;
  title: string;
  url?: string;
  date?: string;
  price?: string;
  source?: string;
  note?: string;
  savedAt?: string;
  updated?: boolean;
};

export type SharingOverlay = Record<string, { role: "view" | "edit"; hideWallet: boolean }>;

const savedKey = (group: string) => "wgi:saved-bookings:" + group;
const sharingKey = (group: string) => "wgi:trip-sharing:" + group;
const tripAiKey = (ownerEmail: string, tripId: string) => "wgi:ai-link-trip:" + ownerEmail.toLowerCase() + ":" + tripId;

export async function addSavedBooking(group: string, draft: Omit<SavedBooking, "id" | "savedAt">): Promise<SavedBooking> {
  const rows = (await rcmd<string[] | null>(["LRANGE", savedKey(group), 0, 99])) ?? [];
  const same = (a?: string, b?: string) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();
  for (const row of rows) {
    try {
      const existing = JSON.parse(row) as SavedBooking;
      if (!existing?.id) continue;
      const urlMatch = Boolean(draft.url && existing.url && same(draft.url, existing.url));
      const titleMatch = same(draft.title, existing.title) && (!draft.url || !existing.url || urlMatch);
      if (!urlMatch && !titleMatch) continue;
      const item: SavedBooking = { ...existing, ...draft, id: existing.id, savedAt: existing.savedAt, updated: true };
      const next = rows.map((entry) => entry === row ? JSON.stringify(item) : entry);
      const commands: (string | number)[][] = [["DEL", savedKey(group)]];
      for (const entry of [...next].reverse()) commands.push(["LPUSH", savedKey(group), entry]);
      await rpipe(commands);
      return item;
    } catch { /* skip */ }
  }
  const item: SavedBooking = { ...draft, id: randomUUID(), savedAt: new Date().toISOString() };
  await rcmd(["LPUSH", savedKey(group), JSON.stringify(item)]);
  await rcmd(["LTRIM", savedKey(group), 0, 99]);
  return item;
}

const savedBodyCache = new Map<string, { raw: string; body: string }>();

function parseSavedRows(rows: string[] | null | undefined) {
  const out: SavedBooking[] = [];
  for (const row of rows ?? []) {
    try {
      const item = JSON.parse(row) as SavedBooking;
      if (item?.id && item.title) out.push(item);
    } catch { /* skip bad row */ }
  }
  return out;
}

export async function listSavedBookings(group: string): Promise<SavedBooking[]> {
  const rows = await rcmd<string[] | null>(["LRANGE", savedKey(group), 0, 99]);
  return parseSavedRows(rows);
}

/** Same list as listSavedBookings, already serialized. Reuses the body while the stored rows are unchanged. */
export async function savedBookingsResponseBody(group: string): Promise<string> {
  const rows = (await rcmd<string[] | null>(["LRANGE", savedKey(group), 0, 99])) ?? [];
  const raw = rows.join("\n");
  const hit = savedBodyCache.get(group);
  if (hit && hit.raw === raw) return hit.body;
  const body = JSON.stringify({ bookings: parseSavedRows(rows) });
  if (savedBodyCache.size > 80) savedBodyCache.clear();
  savedBodyCache.set(group, { raw, body });
  return body;
}

export async function ackSavedBooking(group: string, id: string): Promise<boolean> {
  const rows = (await rcmd<string[] | null>(["LRANGE", savedKey(group), 0, 99])) ?? [];
  const keep: string[] = [];
  let removed = false;
  for (const row of rows) {
    try {
      const item = JSON.parse(row) as SavedBooking;
      if (item?.id === id) { removed = true; continue; }
    } catch { /* keep damaged rows as they were */ }
    keep.push(row);
  }
  if (!removed) return false;
  const commands: (string | number)[][] = [["DEL", savedKey(group)]];
  for (const row of [...keep].reverse()) commands.push(["LPUSH", savedKey(group), row]);
  await rpipe(commands);
  return true;
}

export async function readSharing(group: string): Promise<SharingOverlay> {
  const raw = await rcmd<string | null>(["GET", sharingKey(group)]);
  if (!raw) return {};
  try { return JSON.parse(raw) as SharingOverlay; } catch { return {}; }
}

export async function writeSharing(group: string, overlay: SharingOverlay): Promise<void> {
  await rcmd(["SET", sharingKey(group), JSON.stringify(overlay)]);
}

export async function rememberTripAiToken(ownerEmail: string, tripId: string, token: string): Promise<void> {
  await rcmd(["SET", tripAiKey(ownerEmail, tripId), token]);
}

export async function readTripAiToken(ownerEmail: string, tripId: string): Promise<string | null> {
  return (await rcmd<string | null>(["GET", tripAiKey(ownerEmail, tripId)])) || null;
}

export async function forgetTripAiToken(ownerEmail: string, tripId: string): Promise<void> {
  await rcmd(["DEL", tripAiKey(ownerEmail, tripId)]);
}
