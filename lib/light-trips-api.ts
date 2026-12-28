import { accountCookieName } from "@/lib/account-session";
import { accountKey, dataKey, getAccountData, getAccountRecord, readSessionEmail, redisPipeline, withTrips } from "@/lib/account-core";
import type { AccountData } from "@/lib/account-store";
import { readTeam } from "@/data/team";
import { openStatus, type OpenStatus, type ShareOpens } from "@/lib/share-opens";
import { releaseDeletedTripPasses } from "@/lib/trip-pass-store";
import { identityKey } from "@/lib/identity";
import { releaseOrphaned, type TripPass } from "@/lib/trip-pass";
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
  cover?: string;
  members?: string[];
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
    links.push({ shareId: token, label: traveler?.name?.trim() || "A traveler's own link", live: true, opens: {}, status: BLANK_STATUS });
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
    cover: t.shareId && t.itinerary?.coverPhoto?.kind === "photo" ? `/api/trip-file/${encodeURIComponent(t.shareId)}?id=${encodeURIComponent(t.itinerary.coverPhoto.id)}` : undefined,
    members: (t.itinerary?.travelers ?? []).map((person) => person.name?.trim() || "").filter(Boolean).slice(0, 6),
    updatedAt: t.updatedAt,
    autoReminders: Boolean(t.autoReminders),
    links: linksOf(t),
  }));
}

type AccountRecordLite = { teamOwnerEmail?: string };
const tripResponseCache = new Map<string, { stamp: string; body: string; shareIds: string[]; tripIds: string[] }>();
const parsedAccounts = new Map<string, { raw: string; data: AccountData }>();

function parseStored<T>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try { return JSON.parse(raw) as T; } catch { return null; }
}

function accountDataFromRaw(email: string, raw: string | null | undefined): AccountData {
  if (!raw) return { route: [], favorites: [] };
  const cached = parsedAccounts.get(email);
  if (cached && cached.raw === raw) return cached.data;
  const data = parseStored<AccountData>(raw) ?? { route: [], favorites: [] };
  parsedAccounts.set(email, { raw, data });
  if (parsedAccounts.size > 40) {
    const first = parsedAccounts.keys().next().value;
    if (first) parsedAccounts.delete(first);
  }
  return data;
}


function passKey(account: string) {
  return "white-glove:trip-passes:" + identityKey(account);
}

function passesFromRaw(raw: string | null | undefined): TripPass[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((pass): pass is TripPass => Boolean(pass) && typeof pass === "object" && typeof (pass as TripPass).id === "string" && typeof (pass as TripPass).boughtAt === "string").map((pass) => ({
      id: pass.id,
      boughtAt: pass.boughtAt,
      tripId: typeof pass.tripId === "string" && pass.tripId ? pass.tripId : null,
      spentAt: typeof pass.spentAt === "string" && pass.spentAt ? pass.spentAt : null,
    }));
  } catch {
    return [];
  }
}

async function releasePassesFromRaw(account: string, raw: string | null | undefined, liveTripIds: readonly string[]) {
  const passes = passesFromRaw(raw);
  const next = releaseOrphaned(passes, liveTripIds);
  if (next.some((pass, i) => pass.tripId !== passes[i]?.tripId)) await releaseDeletedTripPasses(account, liveTripIds).catch(() => {});
}

export async function serveAccountTripsGet(request: Request): Promise<Response> {
  const cookies = cookieReader(request.headers.get("cookie"));
  const sessionEmail = readSessionEmail(cookies.get(accountCookieName())?.value);
  if (!sessionEmail) return Response.json({ error: "Please log in first." }, { status: 401 });
  const normalized = sessionEmail.trim().toLowerCase();
  const priorGuess = tripResponseCache.get(normalized);
  const guessedOpens = priorGuess?.shareIds ?? [];
  const loaded = await redisPipeline<string | null>([
    ["GET", accountKey(normalized)],
    ["GET", dataKey(normalized)],
    ["GET", passKey(normalized)],
    ...guessedOpens.map((shareId) => ["GET", `white-glove:share-opens:${shareId}`]),
  ]);
  if (!loaded) return Response.json({ error: "Your trips could not be reached. Please try again." }, { status: 503 });
  const record = parseStored<AccountRecordLite>(loaded[0] ?? null);
  if (!record) return Response.json({ error: "Please log in first." }, { status: 401 });
  let email = normalized;
  const teamOwner = record.teamOwnerEmail ? record.teamOwnerEmail.trim().toLowerCase() : "";
  if (teamOwner && teamOwner !== normalized) {
    const ownerRecord = await getAccountRecord(teamOwner);
    if (readTeam(ownerRecord?.team).some((m) => m.email === normalized && m.status === "active")) email = teamOwner;
  }
  const dataRaw = email === normalized ? (loaded?.[1] ?? "") : "";
  const minute = new Date().toISOString().slice(0, 16);
  const prior = tripResponseCache.get(email);
  if (prior && email === normalized && prior.stamp.startsWith(email + "\n" + dataRaw + "\n") && prior.stamp.endsWith("\n" + minute)) {
    const opensNow = prior.shareIds.length
      ? (prior === priorGuess ? (loaded ?? []).slice(3, 3 + prior.shareIds.length) : await redisPipeline<string | null>(prior.shareIds.map((shareId) => ["GET", `white-glove:share-opens:${shareId}`])))
      : [];
    const stampNow = email + "\n" + dataRaw + "\n" + (opensNow ?? []).join("\n") + "\n" + minute;
    if (prior.stamp === stampNow) {
      await releasePassesFromRaw(email, loaded?.[2] ?? null, prior.tripIds).catch(() => {});
      return new Response(prior.body, { headers: { "content-type": "application/json" } });
    }
  }
  const data = email === normalized ? accountDataFromRaw(normalized, loaded?.[1] ?? null) : await getAccountData(email);
  const { trips: savedTrips, activeId } = withTrips(data);
  const now = new Date().toISOString();
  const summaries = summarize(savedTrips, activeId);
  const shareIds = summaries.flatMap((summary) => summary.links.map((link) => link.shareId));
  const piped = shareIds.length
    ? await redisPipeline<string | null>(shareIds.map((shareId) => ["GET", `white-glove:share-opens:${shareId}`]))
    : [];
  const opensByShare = new Map<string, ShareOpens>();
  shareIds.forEach((shareId, i) => {
    const raw = piped?.[i];
    if (!raw) return;
    try { opensByShare.set(shareId, JSON.parse(raw) as ShareOpens); } catch { /* ignore bad rows */ }
  });
  const needsZone = summaries.some((summary) => summary.links.length > 0);
  const tripTimeZone = needsZone ? (await import("@/lib/trip-timezone")).tripTimeZone : null;
  const trips = summaries.map((summary) => {
    if (summary.links.length === 0 || !tripTimeZone) return summary;
    const zone = tripTimeZone(savedTrips.find((t) => t.id === summary.id)?.itinerary);
    const links = summary.links.map((link) => {
      const opens = opensByShare.get(link.shareId) ?? {};
      return { ...link, opens, status: openStatus(opens, now, zone) };
    });
    return { ...summary, links };
  });

  const stamp = email + "\n" + dataRaw + "\n" + (piped ?? []).join("\n") + "\n" + minute;
  const cached = tripResponseCache.get(email);
  let body: string;
  if (cached && cached.stamp === stamp && email === normalized) body = cached.body;
  else {
    body = JSON.stringify({ trips, activeId: trips.find((t) => t.active)?.id ?? null });
    if (email === normalized) {
      tripResponseCache.set(email, { stamp, body, shareIds, tripIds: trips.map((trip) => trip.id) });
      if (tripResponseCache.size > 40) {
        const first = tripResponseCache.keys().next().value;
        if (first) tripResponseCache.delete(first);
      }
    }
  }
  if (email === normalized) await releasePassesFromRaw(email, loaded?.[2] ?? null, trips.map((trip) => trip.id)).catch(() => {});
  else await releaseDeletedTripPasses(email, trips.map((trip) => trip.id)).catch(() => {});
  return new Response(body, { headers: { "content-type": "application/json" } });
}
