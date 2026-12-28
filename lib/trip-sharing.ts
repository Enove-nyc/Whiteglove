/**
 * Trip sharing set from the app (POST /api/trip-group/sharing).
 *
 * view/edit is written onto the trip's REAL access, not only an overlay:
 * - the traveler's participantRole ("co-organizer" edits shared plans through
 *   their own door, anything else does not), and
 * - the trip's collaborators list, when that traveler's email is on it
 *   ("editor" edits, "viewer" does not).
 * The owner is never in the guests list and is never changed.
 * hideWallet stays in the per-trip overlay and is enforced when a guest reads
 * the wallet or documents.
 */
import { accountWithTrips, dataKey, normalizeId, redis, withTrips } from "@/lib/account-core";
import type { AccountData, SavedTrip } from "@/lib/account-store";
import { readCollaborators } from "@/lib/trip-roles";
import { emailMemberId, ensureRoster, tripGroup } from "@/lib/traveler-identity";
import { readSharing, type SharingOverlay } from "@/lib/app-feature-store";

export type GuestChange = { id: string; role: "view" | "edit"; hideWallet: boolean };

const same = (a: string, b: string) => normalizeId(a) === normalizeId(b);

/** Apply view/edit to the trip record. Returns false only when the write could not be saved. */
export async function applyGuestRoles(ownerEmail: string, tripId: string, changes: GuestChange[]): Promise<boolean> {
  if (!changes.length) return true;
  const roster = await ensureRoster(ownerEmail, tripId);
  if (!roster) return false;
  const owner = normalizeId(ownerEmail);
  const byTraveler = new Map<string, "view" | "edit">();
  for (const change of changes) {
    const member = roster.members.get(change.id);
    if (!member || member.status !== "active" || member.role === "organizer" || !member.travelerId) continue;
    byTraveler.set(member.travelerId, change.role);
  }
  if (!byTraveler.size) return true;
  const key = dataKey(owner);
  for (let attempt = 0; attempt < 4; attempt++) {
    const raw = (await redis<string>(`get/${encodeURIComponent(key)}`))?.result;
    if (!raw) return false;
    const data = JSON.parse(raw) as AccountData;
    const { trips, activeId } = withTrips(data);
    const trip = trips.find((t) => t.id === tripId);
    if (!trip) return false;
    const travelers = trip.itinerary.travelers ?? [];
    const emails = new Map<string, "view" | "edit">();
    const nextTravelers = travelers.map((traveler) => {
      const role = byTraveler.get(traveler.id);
      if (!role) return traveler;
      if (traveler.email && same(traveler.email, owner)) return traveler;
      if (traveler.email?.trim()) emails.set(normalizeId(traveler.email), role);
      const participantRole = role === "edit" ? "co-organizer" as const : "viewer" as const;
      return traveler.participantRole === participantRole ? traveler : { ...traveler, participantRole };
    });
    let collaborators = readCollaborators(trip.collaborators);
    let collaboratorsChanged = false;
    if (emails.size) {
      collaborators = collaborators.map((c) => {
        const role = [...emails].find(([email]) => same(email, c.person))?.[1];
        if (!role || same(c.person, owner)) return c;
        // A commenter is stored as view on the sharing screen, because that
        // screen only offers view or edit. Saving the full guest list must not
        // turn that unchanged view into viewer.
        if (role === "view" && c.role === "commenter") return c;
        const next = role === "edit" ? "editor" as const : "viewer" as const;
        if (c.role === next) return c;
        collaboratorsChanged = true;
        return { ...c, role: next };
      });
    }
    const travelersChanged = nextTravelers.some((t, i) => t !== travelers[i]);
    if (!travelersChanged && !collaboratorsChanged) return true;
    const updated: SavedTrip = {
      ...trip,
      itinerary: { ...trip.itinerary, travelers: nextTravelers },
      ...(collaboratorsChanged ? { collaborators } : {}),
    };
    const next = accountWithTrips(data, trips.map((t) => (t.id === tripId ? updated : t)), activeId);
    const result = await redis<number>(["EVAL", "if redis.call('GET',KEYS[1]) ~= ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2]); return 1", 1, key, raw, JSON.stringify(next)]);
    if (!result) return false;
    if (result.result === 1) {
      const { bumpAccountCacheVersion } = await import("./account-cache-version");
      await bumpAccountCacheVersion(owner);
      return true;
    }
  }
  return false;
}

/** The role a guest really has now, from the trip record. */
export function realGuestRole(trip: SavedTrip, travelerId: string | null): "view" | "edit" {
  const traveler = travelerId ? trip.itinerary.travelers?.find((t) => t.id === travelerId) : undefined;
  if (!traveler) return "view";
  if (traveler.participantRole === "co-organizer") return "edit";
  const email = traveler.email?.trim();
  if (email && readCollaborators(trip.collaborators).some((c) => same(c.person, email) && c.role === "editor")) return "edit";
  return "view";
}

/**
 * Whether this reader must not see the trip wallet and documents.
 * The owner always sees everything. Anyone not identified as a guest is not hidden.
 */
export async function walletHiddenFor(
  ownerEmail: string,
  tripId: string,
  reader: { participantId?: string | null; travelerId?: string | null; email?: string | null },
): Promise<boolean> {
  const owner = normalizeId(ownerEmail);
  if (reader.email && same(reader.email, owner)) return false;
  const group = await tripGroup(owner, tripId);
  const overlay: SharingOverlay = await readSharing(group).catch(() => ({}));
  const hiddenIds = Object.entries(overlay).filter(([, v]) => v?.hideWallet === true).map(([id]) => id);
  if (!hiddenIds.length) return false;
  if (reader.participantId && overlay[reader.participantId]?.hideWallet === true) return true;
  if (!reader.travelerId && !reader.email) return false;
  const roster = await ensureRoster(owner, tripId).catch(() => null);
  if (!roster) return false;
  const readerEmail = reader.email ? normalizeId(reader.email) : "";
  const readerEmailId = readerEmail ? await emailMemberId(group, readerEmail) : "";
  const collaborators = readCollaborators(roster.trip.collaborators);
  const collaboratorHere = Boolean(readerEmail && collaborators.some((c) => same(c.person, readerEmail)));
  for (const id of hiddenIds) {
    const member = roster.members.get(id);
    if (!member || member.role === "organizer") continue;
    if (reader.travelerId && member.travelerId === reader.travelerId) return true;
    if (readerEmailId && id === readerEmailId) return true;
    const traveler = member.travelerId ? roster.trip.itinerary.travelers?.find((t) => t.id === member.travelerId) : undefined;
    if (readerEmail && traveler?.email && same(traveler.email, readerEmail)) return true;
    // A collaborator on this trip is the same guest when their email is the
    // hidden participant's email, or when that participant was created from it.
    if (collaboratorHere && readerEmailId && (id === readerEmailId || (traveler?.email && same(traveler.email, readerEmail)))) return true;
  }
  return false;
}

/** Strip the wallet and documents from a companion trip payload. */
export function hideCompanionWallet<T extends { walletGroups: unknown[]; days?: Array<{ items?: Array<{ note?: string }> }> }>(trip: T): T {
  const days = trip.days?.map((day) => ({
    ...day,
    items: day.items?.map((item) => (item.note && /^Reference /.test(item.note) ? { ...item, note: "" } : item)),
  }));
  return { ...trip, walletGroups: [], ...(days ? { days } : {}) };
}

const scopeIndexKey = (scope: string) => "white-glove:wallet-scope:" + scope;

async function scopeHashOf(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("");
}


const hiddenEmailKey = (email: string) => "white-glove:hidden-wallet-email:" + normalizeId(email);

/** Index hidden guests by their traveler email, so a signed-in guest can be matched without scanning accounts. */
export async function rememberHiddenGuestEmails(ownerEmail: string, tripId: string): Promise<void> {
  const { readJson, writeJson, getTripForIdentity } = await import("@/lib/account-core");
  const trip = await getTripForIdentity(ownerEmail, tripId);
  if (!trip) return;
  const group = await tripGroup(normalizeId(ownerEmail), tripId);
  const overlay = await readSharing(group).catch(() => ({} as SharingOverlay));
  const roster = await ensureRoster(ownerEmail, tripId).catch(() => null);
  if (!roster) return;
  const owner = normalizeId(ownerEmail);
  for (const member of roster.members.values()) {
    if (member.role === "organizer" || !member.travelerId) continue;
    const traveler = trip.itinerary.travelers?.find((item) => item.id === member.travelerId);
    const email = traveler?.email?.trim();
    if (!email) continue;
    const key = hiddenEmailKey(email);
    const list = (await readJson<{ ownerEmail: string; tripId: string; travelerId: string }[]>(key).catch(() => null)) ?? [];
    const hidden = overlay[member.id]?.hideWallet === true;
    const next = list.filter((row) => !(row.ownerEmail === owner && row.tripId === tripId));
    if (hidden) next.push({ ownerEmail: owner, tripId, travelerId: member.travelerId });
    if (JSON.stringify(next) !== JSON.stringify(list)) await writeJson(key, next);
  }
}

export async function hiddenTripsForEmail(email: string): Promise<{ ownerEmail: string; tripId: string; travelerId: string }[]> {
  const { readJson } = await import("@/lib/account-core");
  return (await readJson<{ ownerEmail: string; tripId: string; travelerId: string }[]>(hiddenEmailKey(email)).catch(() => null)) ?? [];
}

/** Remember which trip a wallet scope belongs to, so a signed-in guest can be matched without an email index. */
const rememberedScopes = new Map<string, number>();

export async function rememberWalletScopes(ownerEmail: string, tripId: string): Promise<void> {
  const memo = normalizeId(ownerEmail) + "\n" + tripId;
  const seen = rememberedScopes.get(memo);
  if (seen && Date.now() - seen < 10 * 60 * 1000) return;
  const { getTripForIdentity, writeJson } = await import("@/lib/account-core");
  const trip = await getTripForIdentity(ownerEmail, tripId);
  if (!trip) return;
  const keys = new Set<string>();
  if (trip.shareId) keys.add("trip:" + trip.shareId);
  for (const token of Object.values(trip.travelerShares ?? {})) {
    if (token) {
      keys.add("traveler:" + token);
      keys.add("trip:" + token);
    }
  }
  for (const wallet of Object.values(trip.travelerWalletKeys ?? {})) {
    if (wallet) keys.add("traveler:" + wallet);
  }
  const owner = normalizeId(ownerEmail);
  await Promise.all([...keys].map(async (key) => {
    const scope = await scopeHashOf(key);
    await writeJson(scopeIndexKey(scope), { ownerEmail: owner, tripId });
  }));
  rememberedScopes.set(memo, Date.now());
  await rememberHiddenGuestEmails(ownerEmail, tripId).catch(() => {});
}

/** Trip for a wallet scope, from the scope index written off the trip's own shares. */
export async function tripForWalletScope(scope: string): Promise<{ ownerEmail: string; tripId: string } | null> {
  if (!/^[a-f0-9]{64}$/.test(scope)) return null;
  const { readJson } = await import("@/lib/account-core");
  const found = await readJson<{ ownerEmail?: string; tripId?: string }>(scopeIndexKey(scope)).catch(() => null);
  if (!found?.ownerEmail || !found.tripId) return null;
  return { ownerEmail: found.ownerEmail, tripId: found.tripId };
}
