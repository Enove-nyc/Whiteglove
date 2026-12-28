import { resolveTripGroupAccess } from "@/lib/trip-group-access";
import { familyChatMember } from "@/lib/trip-group-identity";
import { normalizeId } from "@/lib/account-core";
import { ensureRoster } from "@/lib/traveler-identity";
import { readSharing, writeSharing, type SharingOverlay } from "@/lib/app-feature-store";
import type { TripRouteRequest } from "@/lib/trip-route-request";
import { applyGuestRoles, realGuestRole, rememberWalletScopes, type GuestChange } from "@/lib/trip-sharing";
import { getTripForIdentity } from "@/lib/account-core";
import { readShareOpens } from "@/lib/account-store";
import { readCollaborators } from "@/lib/trip-roles";
import { readShareExpiry, readShareExpiryDays, writeShareExpiry } from "@/lib/share-expiry";

export const dynamic = "force-dynamic";
const CODE_RE = /^[A-Za-z0-9_-]{6,128}$/;

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}


function expiryDate(days: 7 | 30) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function daysFromUntil(until: string | null): 7 | 30 | null {
  if (!until) return null;
  const today = new Date().toISOString().slice(0, 10);
  const diff = Math.round((Date.parse(until + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86400000);
  if (diff === 7) return 7;
  if (diff === 30) return 30;
  return null;
}
function isOwner(access: Extract<Awaited<ReturnType<typeof resolveTripGroupAccess>>, { ok: true }>) {
  const ownerId = familyChatMember(access.family.ownerEmail, access.family.tripId, access.family.ownerEmail, "Trip organizer").id;
  return access.member.id === ownerId || (access.senderEmail !== "" && normalizeId(access.senderEmail) === normalizeId(access.family.ownerEmail));
}

async function invitationOf(trip: Awaited<ReturnType<typeof getTripForIdentity>>, travelerId: string | null) {
  const shareId = travelerId ? trip?.travelerShares?.[travelerId] : undefined;
  if (!shareId) return "accepted" as const;
  const opens = await readShareOpens(shareId).catch(() => ({} as { firstOpenedAt?: string }));
  return opens.firstOpenedAt ? "accepted" as const : "pending" as const;
}

function commenterFor(trip: Awaited<ReturnType<typeof getTripForIdentity>>, travelerId: string | null) {
  const traveler = travelerId ? trip?.itinerary.travelers?.find((item) => item.id === travelerId) : undefined;
  const email = traveler?.email?.trim().toLowerCase();
  if (!email) return false;
  return readCollaborators(trip?.collaborators).some((person) => person.person.trim().toLowerCase() === email && person.role === "commenter");
}

async function guestsFor(ownerEmail: string, tripId: string, group: string) {
  const [roster, overlay] = await Promise.all([ensureRoster(ownerEmail, tripId), readSharing(group)]);
  const trip = roster?.trip ?? (await getTripForIdentity(ownerEmail, tripId));
  const guests = [];
  const seenEmails = new Set<string>();
  for (const member of roster?.members.values() ?? []) {
    if (member.status !== "active" || member.role === "organizer") continue;
    const saved = overlay[member.id];
    const role = trip ? realGuestRole(trip, member.travelerId) : (member.role === "co-organizer" ? "edit" : "view");
    const commenter = role !== "edit" && commenterFor(trip, member.travelerId);
    const accessRole = role === "edit" || member.role === "co-organizer" ? "co-organizer" : commenter ? "commenter" : "traveler";
    const traveler = member.travelerId ? trip?.itinerary.travelers?.find((item) => item.id === member.travelerId) : undefined;
    if (traveler?.email) seenEmails.add(traveler.email.trim().toLowerCase());
    guests.push({
      id: member.id,
      travelerId: member.travelerId,
      name: member.name,
      role,
      hideWallet: saved?.hideWallet ?? false,
      accessRole,
      invitation: await invitationOf(trip, member.travelerId),
      canResend: true,
      canRevoke: true,
    });
  }
  for (const person of readCollaborators(trip?.collaborators)) {
    const email = person.person.trim().toLowerCase();
    if (!email || seenEmails.has(email) || email === ownerEmail.trim().toLowerCase()) continue;
    const accessRole = person.role === "editor" ? "co-organizer" : person.role === "commenter" ? "commenter" : "view-only";
    guests.push({
      id: "collab:" + email,
      travelerId: null,
      name: person.person,
      role: person.role === "editor" ? "edit" : "view",
      hideWallet: false,
      accessRole,
      invitation: "accepted",
      canResend: false,
      canRevoke: true,
    });
  }
  return guests;
}

async function readerAccessRole(access: Extract<Awaited<ReturnType<typeof resolveTripGroupAccess>>, { ok: true }>) {
  if (isOwner(access)) return "owner";
  const roster = await ensureRoster(access.family.ownerEmail, access.family.tripId);
  const member = roster?.members.get(access.member.id);
  if (member?.role === "co-organizer" || member?.role === "organizer") return "co-organizer";
  const trip = roster?.trip ?? (await getTripForIdentity(access.family.ownerEmail, access.family.tripId));
  if (trip && realGuestRole(trip, member?.travelerId ?? null) === "edit") return "co-organizer";
  if (commenterFor(trip, member?.travelerId ?? null)) return "commenter";
  if (access.senderEmail) {
    const collab = readCollaborators(trip?.collaborators).find((person) => person.person.trim().toLowerCase() === access.senderEmail.trim().toLowerCase());
    if (collab?.role === "editor") return "co-organizer";
    if (collab?.role === "commenter") return "commenter";
    if (collab?.role === "viewer") return "view-only";
  }
  return "traveler";
}

/** GET /api/trip-group/sharing?code= → {guests:[{id,name,role,hideWallet}]} */
export async function GET(request: TripRouteRequest) {
  const code = (new URL(request.url).searchParams.get("code") ?? "").trim();
  if (!CODE_RE.test(code)) return reply({ error: "That trip code is not active." }, 404);
  const access = await resolveTripGroupAccess(request, code, { names: false });
  if (!access.ok) return reply({ error: access.error }, access.status);
  const guests = await guestsFor(access.family.ownerEmail, access.family.tripId, access.member.group);
  const you = await readerAccessRole(access);
  const visible = you === "owner" || you === "co-organizer"
    ? guests
    : guests.filter((guest) => guest.id === access.member.id).map((guest) => ({ ...guest, canResend: false, canRevoke: false }));
  await rememberWalletScopes(access.family.ownerEmail, access.family.tripId).catch(() => {});
  const expiresOn = await readShareExpiry(code);
  const trip = await getTripForIdentity(access.family.ownerEmail, access.family.tripId);
  const viewOnlyUrl = (you === "owner" || you === "co-organizer") && trip?.shareId ? `/i/${encodeURIComponent(trip.shareId)}` : null;
  return reply({ guests: visible, you, expiresOn, linkExpiryDays: (await readShareExpiryDays(code)) ?? daysFromUntil(expiresOn), viewOnlyUrl, roles: ["owner", "co-organizer", "traveler", "commenter", "view-only"] });
}

/** POST /api/trip-group/sharing {code, guests} → {ok:true}. Owner only. */
export async function POST(request: TripRouteRequest) {
  const body = await request.json().catch(() => null) as { code?: string; guests?: unknown; linkExpiryDays?: unknown } | null;
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  if (!CODE_RE.test(code)) return reply({ error: "That trip code is not active." }, 404);
  const expiryGiven = body != null && Object.prototype.hasOwnProperty.call(body, "linkExpiryDays");
  if (!Array.isArray(body?.guests) && !expiryGiven) return reply({ error: "Send the guests list." }, 400);
  if (expiryGiven && body?.linkExpiryDays !== 7 && body?.linkExpiryDays !== 30 && body?.linkExpiryDays !== null) {
    return reply({ error: "linkExpiryDays must be 7, 30, or null." }, 400);
  }
  const access = await resolveTripGroupAccess(request, code, { names: false });
  if (!access.ok) return reply({ error: access.error }, access.status);
  if (!isOwner(access)) return reply({ error: "Only the trip owner can change sharing.", code: "forbidden" }, 403);
  if (expiryGiven) {
    const days = body?.linkExpiryDays;
    await writeShareExpiry(code, days === 7 || days === 30 ? expiryDate(days) : null, days === 7 || days === 30 ? days : null);
  }
  if (!Array.isArray(body?.guests)) {
    const expiresOn = await readShareExpiry(code);
    return reply({ ok: true, expiresOn, linkExpiryDays: (await readShareExpiryDays(code)) ?? daysFromUntil(expiresOn) });
  }
  const overlay: SharingOverlay = await readSharing(access.member.group);
  const roster = await ensureRoster(access.family.ownerEmail, access.family.tripId);
  const ownerId = familyChatMember(access.family.ownerEmail, access.family.tripId, access.family.ownerEmail, "Trip organizer").id;
  const changes: GuestChange[] = [];
  for (const raw of body.guests.slice(0, 80)) {
    if (!raw || typeof raw !== "object") continue;
    const guest = raw as { id?: unknown; role?: unknown; hideWallet?: unknown };
    if (typeof guest.id !== "string" || !guest.id) continue;
    const role = guest.role === "edit" ? "edit" : guest.role === "view" ? "view" : null;
    if (!role) return reply({ error: "Each guest role is view or edit." }, 400);
    // The owner is never a guest and can never be demoted.
    const member = roster?.members.get(guest.id);
    if (guest.id === ownerId || member?.role === "organizer") continue;
    overlay[guest.id] = { role, hideWallet: guest.hideWallet === true };
    changes.push({ id: guest.id, role, hideWallet: guest.hideWallet === true });
  }
  const applied = await applyGuestRoles(access.family.ownerEmail, access.family.tripId, changes);
  if (!applied) return reply({ error: "Could not save sharing. Try again." }, 503);
  await writeSharing(access.member.group, overlay);
  await rememberWalletScopes(access.family.ownerEmail, access.family.tripId).catch(() => {});
  const expiresOn = await readShareExpiry(code);
  return reply({ ok: true, expiresOn, linkExpiryDays: (await readShareExpiryDays(code)) ?? daysFromUntil(expiresOn) });
}
