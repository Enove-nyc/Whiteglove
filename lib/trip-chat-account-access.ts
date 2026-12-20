/**
 * The website-account checks of the trip chat access (lib/trip-group-access.ts),
 * on the thin account core (lib/account-core.ts) instead of lib/account-store.ts.
 *
 * WHY (CPU). lib/account-store.ts brings luxon, tz-lookup, web-push and most of
 * the product, about 500 KB of modules. The call and chat routes loaded it on
 * every cold isolate, which showed as $workers.cpuTimeMs spikes of 220-630 ms.
 *
 * SAME DECISIONS. tripChatInvite answers exactly what getSharedTraveler(shareId,
 * viewerEmail) answers for the fields the chat reads (null, or ownerEmail,
 * tripId, traveler and privateInvite), with the same checks in the same order.
 * tripChatOwned answers what getOwnedTripChatAccess answers.
 */
import { getAccountData, getShareOwnerEmail, normalizeId, readJson, travelerShareKey, withTrips } from "@/lib/account-core";

type InviteRecord = { ownerEmail: string; tripId: string; travelerId: string; invitedEmail?: string; personal?: boolean };

export async function tripChatInvite(shareId: string, viewerEmail?: string | null) {
  const rec = await readJson<InviteRecord>(travelerShareKey(shareId));
  if (!rec) return null;
  const viewer = normalizeId(viewerEmail ?? "");
  if (!viewer || (rec.invitedEmail && viewer !== rec.ownerEmail && viewer !== rec.invitedEmail)) return null;
  const data = await getAccountData(rec.ownerEmail);
  const trip = withTrips(data).trips.find((t) => t.id === rec.tripId);
  const traveler = trip?.itinerary.travelers?.find((p) => p.id === rec.travelerId);
  if (!trip || !traveler || trip.travelerShares?.[traveler.id] !== shareId) return null;
  if (rec.invitedEmail && normalizeId(traveler.email ?? "") !== rec.invitedEmail) return null;
  if (!rec.invitedEmail && viewer !== rec.ownerEmail && viewer !== normalizeId(traveler.email ?? "")) return null;
  const personal = Boolean(rec.invitedEmail || rec.personal);
  return { ownerEmail: rec.ownerEmail, tripId: rec.tripId, traveler, privateInvite: personal };
}

export async function tripChatOwned(shareId: string, viewerEmail: string) {
  const ownerEmail = await getShareOwnerEmail(shareId);
  if (!ownerEmail || ownerEmail !== normalizeId(viewerEmail)) return null;
  const trip = withTrips(await getAccountData(ownerEmail)).trips.find((t) => t.shareId === shareId);
  return trip ? { ownerEmail, tripId: trip.id } : null;
}
