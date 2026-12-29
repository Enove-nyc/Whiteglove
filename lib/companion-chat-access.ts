import {
  dataKey,
  getAccountData,
  getAccountRecord,
  getShareOwnerEmail,
  hasAccountStorage,
  normalizeId,
  readJson,
  shareKey,
  travelerShareKey,
  withTrips,
  writeJson,
} from "@/lib/account-core";
import type { PushSubscriptionRecord } from "@/data/push-subscriptions";

export { accountCookieName, getCurrentAccountData } from "@/lib/account-core";

type Traveler = { id: string; name?: string; email?: string };

/**
 * The companion chat only needs who a traveler link belongs to, which thread
 * it opens, and the traveler's name. The full getSharedTraveler also builds
 * the itinerary, attachments and pictures, which pulls in lib/account-store.ts.
 * The checks below are the same checks, in the same order.
 */
async function sharedTravelerChat(shareId: string, viewerEmail?: string | null) {
  const rec = await readJson<{ ownerEmail: string; tripId: string; travelerId: string; invitedEmail?: string; personal?: boolean }>(travelerShareKey(shareId));
  if (!rec) return null;
  const viewer = normalizeId(viewerEmail ?? "");
  if (!viewer || (rec.invitedEmail && viewer !== rec.ownerEmail && viewer !== rec.invitedEmail)) return null;
  const [data] = await Promise.all([getAccountData(rec.ownerEmail), getAccountRecord(rec.ownerEmail)]);
  const trip = withTrips(data).trips.find((t) => t.id === rec.tripId);
  const traveler = trip?.itinerary.travelers?.find((p) => p.id === rec.travelerId) as Traveler | undefined;
  if (!trip || !traveler || trip.travelerShares?.[traveler.id] !== shareId) return null;
  if (rec.invitedEmail && normalizeId(traveler.email ?? "") !== rec.invitedEmail) return null;
  if (!rec.invitedEmail && viewer !== rec.ownerEmail && viewer !== normalizeId(traveler.email ?? "")) return null;
  const personal = Boolean(rec.invitedEmail || rec.personal);
  return {
    ownerEmail: rec.ownerEmail,
    traveler,
    internalChatKey: personal ? shareId : trip.shareId,
    privateInvite: personal,
  };
}

async function shareKind(shareId: string): Promise<"client" | "self" | null> {
  const rec = await readJson<{ ownerEmail?: unknown; kind?: unknown }>(shareKey(shareId));
  if (!rec?.ownerEmail) return null;
  return rec.kind === "client" || rec.kind === "self" ? rec.kind : "client";
}

export async function resolveCompanionShare(shareId: string, viewerEmail?: string | null): Promise<{ ownerEmail: string; chatKey: string; privateInvite?: boolean } | null> {
  const ownerEmail = await getShareOwnerEmail(shareId);
  if (ownerEmail) {
    if ((await shareKind(shareId)) === "self") return null;
    return { ownerEmail, chatKey: shareId };
  }
  const traveler = await sharedTravelerChat(shareId, viewerEmail);
  if (traveler?.internalChatKey) return { ownerEmail: traveler.ownerEmail, chatKey: traveler.internalChatKey, privateInvite: traveler.privateInvite };
  return null;
}

export async function getSharedTraveler(shareId: string, viewerEmail?: string | null) {
  return sharedTravelerChat(shareId, viewerEmail);
}

export async function readAccountPushSubscriptions(email: string): Promise<PushSubscriptionRecord[]> {
  const data = await getAccountData(normalizeId(email));
  return data.pushSubscriptions ?? [];
}

function invitePushKey(shareId: string) {
  return `white-glove:traveler-invite-push:${shareId}`;
}

export async function readInvitePushSubscriptions(shareId: string, organizerEmail: string): Promise<PushSubscriptionRecord[]> {
  const invite = await sharedTravelerChat(shareId, organizerEmail);
  if (!invite?.privateInvite || invite.ownerEmail !== normalizeId(organizerEmail)) return [];
  return await readJson<PushSubscriptionRecord[]>(invitePushKey(shareId)) ?? [];
}

export async function removeAccountPushSubscription(email: string, endpoint: string): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  if (!data.pushSubscriptions?.length) return true;
  const next = {
    ...data,
    pushSubscriptions: data.pushSubscriptions.filter((s) => s.endpoint !== endpoint),
    updatedAt: new Date().toISOString(),
  };
  return await writeJson(dataKey(normalized), next);
}
