import { accountCookieName } from "@/lib/account-session";
import { getAccountData, getCurrentAccountData, readJson, withTrips } from "@/lib/account-core";
import { resolveBusinessOwner } from "@/lib/account-itinerary-core";
import { openStatus, type OpenStatus, type ShareOpens } from "@/lib/share-opens";
import { tripTimeZone } from "@/lib/trip-timezone";
import { releaseDeletedTripPasses } from "@/lib/trip-pass-store";
import { cookieReader } from "@/lib/light-trip-api";
import type { Itinerary } from "@/data/itinerary";

type SavedTrip = ReturnType<typeof withTrips>["trips"][number];

/**
 * Light GET /api/account/trips answered directly in the Worker before Next.
 *
 * WHY (MAN-9): Tester measured GET /api/account/trips at 297.5 ms warm median
 * (573 ms max) through Next + lib/account-store.ts. This handler produces the
 * exact same { trips, activeId } payload using only lib/account-core.ts and
 * the small share-opens / trip-pass helpers.
 */

type TripLinkStatus = {
  shareId: string;
  label: string;
  live: boolean;
  opens: ShareOpens;
  status: OpenStatus;
};

type TripSummary = {
  id: string;
  name: string;
  client: string;
  advisor: string;
  active: boolean;
  stops: number;
  places: number;
  days: number;
  startDate: string;
  endDate: string;
  shared: boolean;
  shareId?: string;
  updatedAt: string;
  autoReminders: boolean;
  links: TripLinkStatus[];
};

const BLANK_STATUS: OpenStatus = { text: "Not opened yet", detail: "", state: "unopened" };

function dayCount(itinerary?: Itinerary): number {
  const start = Date.parse(`${itinerary?.startDate ?? ""}T00:00:00Z`);
  const end = Date.parse(`${itinerary?.endDate ?? ""}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 0;
  return Math.round((end - start) / 86_400_000) + 1;
}

function linksOf(t: SavedTrip): TripLinkStatus[] {
  const links: TripLinkStatus[] = [];
  if (t.shareId) links.push({ shareId: t.shareId, label: "The trip link", live: true, opens: {}, status: BLANK_STATUS });
  for (const [travelerId, token] of Object.entries(t.travelerShares ?? {})) {
    if (!token || token === t.shareId) continue;
    const traveler = t.itinerary?.travelers?.find((p) => p.id === travelerId);
    links.push({ shareId: token, label: traveler?.name?.trim() || "A traveller's own link", live: true, opens: {}, status: BLANK_STATUS });
  }
  for (const token of t.revokedShareIds ?? []) {
    if (!token || links.some((l) => l.shareId === token)) continue;
    links.push({ shareId: token, label: "A stopped link", live: false, opens: {}, status: BLANK_STATUS });
  }
  return links;
}

function summarize(trips: SavedTrip[], activeId: string): TripSummary[] {
  return trips.map((t) => ({
    id: t.id,
    name: t.name,
    client: t.client?.trim() ?? "",
    advisor: t.advisor?.trim() ?? "",
    active: t.id === activeId,
    stops: t.itinerary?.activities?.length ?? 0,
    places: t.route?.length ?? 0,
    days: dayCount(t.itinerary),
    startDate: t.itinerary?.startDate ?? "",
    endDate: t.itinerary?.endDate ?? "",
    shared: Boolean(t.shareId),
    shareId: t.shareId,
    updatedAt: t.updatedAt,
    autoReminders: Boolean(t.autoReminders),
    links: linksOf(t),
  }));
}

export async function serveAccountTripsGet(request: Request): Promise<Response> {
  const cookies = cookieReader(request.headers.get("cookie"));
  const account = await getCurrentAccountData(cookies.get(accountCookieName())?.value);
  const email = account?.email ? await resolveBusinessOwner(account.email) : null;
  if (!email || !account) return Response.json({ error: "Please log in first." }, { status: 401 });

  const data = email === account.email ? account.data : await getAccountData(email);
  const { trips: savedTrips, activeId } = withTrips(data);
  const now = new Date().toISOString();
  const summaries = summarize(savedTrips, activeId);
  const trips = await Promise.all(
    summaries.map(async (summary) => {
      if (summary.links.length === 0) return summary;
      const zone = tripTimeZone(savedTrips.find((t) => t.id === summary.id)?.itinerary);
      const links = await Promise.all(
        summary.links.map(async (link) => {
          const opens = (await readJson<ShareOpens>(`white-glove:share-opens:${link.shareId}`).catch(() => null)) ?? {};
          return { ...link, opens, status: openStatus(opens, now, zone) };
        }),
      );
      return { ...summary, links };
    }),
  );

  await releaseDeletedTripPasses(email, trips.map((trip) => trip.id)).catch(() => {});
  return Response.json({ trips, activeId: trips.find((t) => t.active)?.id ?? null });
}
