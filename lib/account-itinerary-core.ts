import { randomBytes } from "node:crypto";
import { readTeam } from "@/data/team";
import type { ItineraryChange } from "@/data/trip-changes";
import type { TripAlert } from "@/data/trip-alerts";
import type { Itinerary } from "@/data/itinerary";
import { accountWithTrips, getAccountData, getAccountRecord, getCurrentAccountData, hasAccountStorage, normalizeId, writeJson, dataKey, withTrips } from "@/lib/account-core";

/**
 * The itinerary read and save of /api/account/itinerary, on the thin account
 * core (lib/account-core.ts) instead of lib/account-store.ts.
 *
 * WHY (CPU, free plan 10 ms). lib/account-store.ts brings most of the product.
 * The Worker answers GET and POST /api/account/itinerary before Next with these
 * functions (lib/light-trip-api.ts). lib/account-store.ts re-exports them, so
 * the Next route and every other caller keep using exactly this code.
 */

export async function resolveBusinessOwner(email: string): Promise<string> {
  const normalized = normalizeId(email);
  const record = await getAccountRecord(normalized);
  if (!record?.teamOwnerEmail) return normalized;
  const owner = normalizeId(record.teamOwnerEmail);
  if (owner === normalized) return normalized;
  const ownerRecord = await getAccountRecord(owner);
  const listedActive = readTeam(ownerRecord?.team).some((m) => m.email === normalized && m.status === "active");
  return listedActive ? owner : normalized;
}

export async function getTripItinerary(email: string, id?: string) {
  const data = await getAccountData(email);
  const { trips, activeId } = withTrips(data);
  const trip = id ? trips.find((t) => t.id === id) : (trips.find((t) => t.id === activeId) ?? trips[0]);
  return trip
    ? {
        itinerary: trip.itinerary,
        tripId: trip.id,
        tripName: trip.name,
        client: trip.client?.trim() ?? "",
        advisor: trip.advisor?.trim() ?? "",
        shareId: trip.shareId,
      }
    : null;
}

const CHANGE_COALESCE_MS = 30 * 60 * 1000;
function tripAlertId() {
  return randomBytes(6).toString("base64url");
}

function coalesceItineraryChange(
  alerts: TripAlert[],
  change: ItineraryChange,
  now: string,
  idFor: () => string,
): TripAlert[] {
  const last = alerts[alerts.length - 1];
  const recent = last ? Date.parse(now) - Date.parse(last.createdAt) < CHANGE_COALESCE_MS : false;
  if (last && last.kind === "itinerary_update" && !last.acknowledged && recent) {
    return [...alerts.slice(0, -1), { id: idFor(), kind: "itinerary_update", title: change.title, note: change.note, targets: change.targets, createdAt: now, acknowledged: false, ...(change.feed ? { data: change.feed } : {}) }];
  }
  return [
    ...alerts,
    { id: idFor(), kind: "itinerary_update", title: change.title, note: change.note, targets: change.targets, createdAt: now, acknowledged: false, ...(change.feed ? { data: change.feed } : {}) },
  ];
}

async function writeTrips(email: string, trips: ReturnType<typeof withTrips>["trips"], activeId: string) {
  const normalized = normalizeId(email);
  const next = accountWithTrips(await getAccountData(normalized), trips, activeId);
  const ok = await writeJson(dataKey(normalized), next);
  return ok ? true : false;
}

/**
 * Tells the trip's travelers about a saved change. lib/account-store.ts sets
 * this to its own queueTripUpdatePush when it loads. The Worker's light path
 * loads this module without lib/account-store.ts; there the push is loaded on
 * demand, and only when push sending is configured.
 */
type PushFn = (owner: string, tripId: string, shareId: string, tripName: string | undefined, change: ItineraryChange) => Promise<void>;
let pushImpl: PushFn | null = null;
export function setTripUpdatePush(fn: PushFn) { pushImpl = fn; }

async function queueTripUpdatePushLight(owner: string, tripId: string, shareId: string, tripName: string | undefined, change: ItineraryChange): Promise<void> {
  const { fcmConfigured } = await import("@/lib/fcm");
  if (!fcmConfigured()) return;
  const run = async () => {
    const [{ tripGroup }, { notifyTripUpdatePush }] = await Promise.all([import("@/lib/traveler-identity"), import("@/lib/fcm-notify")]);
    await notifyTripUpdatePush({ group: await tripGroup(owner, tripId), shareId, title: change.feed?.sender || tripName || "Your trip", summary: change.note || change.title, ...(change.feed ? { pickup: { sender: change.feed.sender, oldTime: change.feed.oldTime, newTime: change.feed.newTime, itemId: change.feed.itemId }, route: "booking" as const, rowId: change.feed.itemId } : {}) });
  };
  const { backgroundWaitUntil } = await import("@/lib/background-work");
  const waitUntil = backgroundWaitUntil();
  if (waitUntil) { waitUntil(run().catch(() => undefined)); return; }
  await run().catch(() => undefined);
}


const COMPUTED_ACTIVITY_FIELDS = ["arrivalTime", "departureTime", "arrivesLate", "distanceFromPrev", "travelMinutesFromPrev", "travelIsMeasured", "travelSource"] as const;

/** Keep only entered activity fields. Arrival, departure and distance are computed on read. */
export function stripComputedActivityFields(itinerary: Itinerary): Itinerary {
  const base = { ...itinerary } as Itinerary & { travelerName?: string };
  if (typeof base.travelerName === "string" && !base.travelerName.trim()) delete base.travelerName;
  if (!Array.isArray(base.activities)) return base;
  return {
    ...base,
    activities: base.activities.map((activity) => {
      const next = { ...activity } as Record<string, unknown>;
      for (const field of COMPUTED_ACTIVITY_FIELDS) delete next[field];
      if (typeof next.travelerName === "string" && !next.travelerName.trim()) delete next.travelerName;
      return next as typeof activity;
    }),
  };
}

export async function saveAccountItinerary(email: string, itinerary: Itinerary, id?: string) {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  if (id && !trips.some((t) => t.id === id)) return false;
  const targetId = id ?? activeId;
  const target = trips.find((t) => t.id === targetId);
  const now = new Date().toISOString();
  const stamped = { ...stripComputedActivityFields(itinerary), updatedAt: now };

  const change = target?.shareId ? (await import("@/data/trip-changes")).summarizeItineraryChange(target.itinerary, stamped) : null;
  if (change?.pickup && target?.shareId) {
    const record = await getAccountRecord(normalized).catch(() => null);
    const sender = record?.name?.trim() || "Trip organizer";
    change.feed = { type: "update", change: "pickup", sender, oldTime: change.pickup.oldTime, newTime: change.pickup.newTime, itemId: change.pickup.itemId, trip: target.shareId };
  }

  const next = trips.map((t) => {
    if (t.id !== targetId) return t;
    const withPlan = { ...t, itinerary: stamped, name: stamped.title?.trim() || t.name, updatedAt: now };
    // Existing trips with no published snapshot treat the state before this
    // save as published, so travelers keep seeing it until Review & publish.
    if (!t.travelerPublication) {
      withPlan.travelerPublication = { itinerary: t.itinerary, updatedAt: t.updatedAt || t.itinerary.updatedAt || now };
    }
    if (change) withPlan.alerts = coalesceItineraryChange(t.alerts ?? [], change, now, tripAlertId);
    // Travelers read the published alert list when a publication exists.
    // Record the saved change there too, without replacing the published plan.
    if (change && withPlan.travelerPublication) {
      withPlan.travelerPublication = {
        ...withPlan.travelerPublication,
        alerts: coalesceItineraryChange(withPlan.travelerPublication.alerts ?? [], change, now, tripAlertId).slice(-50),
      };
    }
    return withPlan;
  });
  const saved = Boolean(await writeTrips(normalized, next, activeId));
  if (saved && change && target?.shareId) await (pushImpl ?? queueTripUpdatePushLight)(normalized, targetId, target.shareId, stamped.title?.trim() || target.name, change);
  if (saved && target?.shareId) {
    const { refreshShareCopies } = await import("./share-refresh");
    await refreshShareCopies(target.shareId).catch(() => undefined);
  }
  return saved;
}

export { getCurrentAccountData };
