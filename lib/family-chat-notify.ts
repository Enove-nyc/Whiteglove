import { getAccountData, normalizeId, redis, travelerShareKey, withTrips } from "@/lib/account-core";
import type { PushSubscriptionRecord } from "@/data/push-subscriptions";

function invitePushKey(shareId: string) {
  return `white-glove:traveler-invite-push:${shareId}`;
}

/** Same deliveries as the account-store helper, without loading that module. */
export async function notifyFamilyChat(owner: string, tripId: string, sender: string, channel = "general") {
  const trip = withTrips(await getAccountData(owner)).trips.find((item) => item.id === tripId);
  if (!trip) return;
  const tokens = Object.entries(trip.travelerShares ?? {}).flatMap(([id, token]) => {
    const email = normalizeId(trip.itinerary.travelers?.find((person) => person.id === id)?.email ?? "");
    return email && email !== sender ? [{ token, email }] : [];
  });
  if (tokens.length === 0) return;
  const keys = tokens.flatMap(({ token }) => [travelerShareKey(token), invitePushKey(token)]).map(encodeURIComponent);
  const records = (await redis<(string | null)[]>(`mget/${keys.join("/")}`))?.result ?? [];
  const deliveries = tokens.flatMap(({ token, email }, index) => {
    const share = records[index * 2];
    const subscriptions = records[index * 2 + 1];
    if (!share || !subscriptions || JSON.parse(share).invitedEmail !== email) return [];
    return [{ token, subscriptions: JSON.parse(subscriptions) as PushSubscriptionRecord[] }];
  });
  const seen = new Set<string>();
  for (const { token, subscriptions } of deliveries) {
    const devices = subscriptions.filter(({ endpoint }) => {
      if (seen.has(endpoint)) return false;
      seen.add(endpoint);
      return true;
    });
    if (devices.length) {
      const { sendPushToSubscriptions } = await import("@/lib/push-notify");
      await sendPushToSubscriptions(devices, {
        title: "New family trip message",
        body: "Open White Glove to read your trip chat.",
        url: `/t/${encodeURIComponent(token)}/app?screen=messages${channel === "general" ? "" : `&channel=${encodeURIComponent(channel)}`}`,
        channel,
      });
    }
  }
}
