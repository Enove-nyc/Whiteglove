/**
 * A shared trip, shaped for the native app (GET /api/native/v1/trips/{shareId}).
 *
 * PURE AND CHEAP. Everything here is a plain transform of the itinerary the
 * share link already resolved to (lib/account-store.ts), so the route spends
 * its CPU on one Redis read and this one pass — no border-cost lookups, no
 * zmanim, no geocoding, no network. The free Workers plan gives a request
 * 10 ms of CPU; a trip of a few dozen items is well inside that.
 *
 * NOTHING IS INVENTED. Each optional block is built only from fields the
 * trip already holds, and is left OFF the payload when there is nothing real
 * to put in it (see types/native-api.ts). An empty array is never sent as a
 * placeholder: the app reads "field present" as "show the card".
 *
 * The itinerary passed in must already be the one this viewer may see — the
 * share loaders redact other travelers' notes, email and phone, and drop
 * items scoped to other families, before it gets here.
 */

import { coordinatesToPoint } from "@/data/route-utils";
import { budgetTotals, normalizeTripBudget } from "@/data/trip-budget";
import { buildDays as buildItineraryDays, flightArrivalDate, travelersOf, type Itinerary } from "@/data/itinerary";
import { SAMPLE_TRIP_CODE } from "@/data/sample-itinerary";
import { TRIP_COPY } from "@/lib/trip-page-copy";
import { travelMethodOf, type TravelMethod } from "@/lib/travel-method";
import { closedDaysFor, closedDayWarningFor } from "@/lib/closed-days";
import { buildTripMap } from "@/lib/native-trip-map";
import { CANONICAL_ORIGIN } from "@/lib/canonical-origin";
import { buildDays, buildNextItem, withItemZones } from "@/lib/native-trip-days";
import { isKnownZone } from "@/lib/native-trip-zones";
import { buildBookingFacts, buildCheckIn, buildQuickLinks, buildSupport } from "@/lib/native-trip-facts";
import {
  NATIVE_API_VERSION,
  type NativeItem,
  type NativeTrip,
  type NativeTripResponse,
  type NativeTraveler,
} from "@/types/native-api";

const CLOCK = /^\d{2}:\d{2}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const clock = (value?: string) => (value && CLOCK.test(value.trim()) ? value.trim() : undefined);
const date = (value?: string) => (value && DATE.test(value.trim()) ? value.trim() : undefined);
const text = (value?: string, max = 300) => {
  const v = value?.trim();
  return v ? v.slice(0, max) : undefined;
};

/** Only absolute http(s) links; anything else (javascript:, relative) is dropped. */
export function safeHref(value?: string): string | undefined {
  const v = value?.trim();
  if (!v) return undefined;
  try {
    const url = new URL(v);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** "Sarah Cohen" → "Sarah". Never a surname, never an email. */
export function firstName(name?: string): string {
  const word = (name ?? "").trim().split(/\s+/)[0] ?? "";
  return word.includes("@") ? "" : word.slice(0, 40);
}

/** Drop undefined keys so a missing fact is absent from the JSON, not null. */
export function compact<T extends Record<string, unknown>>(value: T): T {
  for (const key of Object.keys(value)) if (value[key] === undefined) delete value[key];
  return value;
}

/**
 * NAT-073: a traveler is the organizer when their email is the trip owner's email.
 * Without the owner email nobody is marked.
 */
export function travelerIsOrganizer(t: { id: string; email?: string; isOrganizer?: boolean }, ownerEmail?: string | null): boolean {
  if (t.id === "organizer" || (t as { isOrganizer?: boolean }).isOrganizer === true) return true;
  const owner = ownerEmail?.trim().toLowerCase();
  const email = t.email?.trim().toLowerCase();
  return Boolean(owner && email && owner === email);
}

function tripFileUrl(shareId: string, id: string) {
  return `/api/trip-file/${encodeURIComponent(shareId)}?id=${encodeURIComponent(id)}`;
}

function sharedPhotoId(files: Array<{ id?: string; kind?: string; shared?: boolean }> | undefined) {
  const photo = (files ?? []).find((file) => file.kind === "photo" && file.shared === true && typeof file.id === "string" && file.id);
  return photo?.id;
}

function freeCancel(value: unknown) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
}

export function nativeTravelers(itin: Itinerary, ownerEmail?: string | null, shareId?: string): NativeTraveler[] {
  return travelersOf(itin).flatMap((t) => {
    const name = firstName(t.name);
    const photoId = shareId ? sharedPhotoId((t as { attachments?: Array<{ id?: string; kind?: string; shared?: boolean }> }).attachments) : undefined;
    return name ? [compact({ id: t.id, firstName: name, kind: t.kind, isOrganizer: travelerIsOrganizer(t, ownerEmail), photoUrl: photoId && shareId ? tripFileUrl(shareId, photoId) : undefined })] : [];
  });
}

const sortKey = (item: NativeItem) => `${item.date}T${item.startTime ?? (item.kind === "stay" ? "23:59" : "12:00")}`;

export function nativeItems(itin: Itinerary, shareId?: string): NativeItem[] {
  const items: NativeItem[] = [];
  for (const f of itin.flights ?? []) {
    const d = date(f.date);
    if (!d || !f.from || !f.to) continue;
    const arrive = date(flightArrivalDate(f));
    const airline = text(f.airline, 80);
    const flightNo = text(f.flightNo, 12);
    items.push(compact({
      id: f.id,
      kind: "flight" as const,
      title: [airline, flightNo].filter(Boolean).join(" ") || `${f.from} → ${f.to}`,
      date: d,
      endDate: arrive && arrive !== d ? arrive : undefined,
      startTime: clock(f.departTime),
      endTime: clock(f.arriveTime),
      from: f.from.toUpperCase(),
      to: f.to.toUpperCase(),
      via: f.stops?.length ? f.stops.map((s) => s.airport.toUpperCase()).filter(Boolean) : undefined,
      airline,
      flightNo,
      bookedOnSite: f.bookedOnSite ? true : undefined,
      cancelled: typeof f.cancelled === "boolean" ? f.cancelled : undefined,
      arrivalTerminal: text(f.arrivalTerminal, 40),
      baggageBelt: text(f.baggageBelt, 40),
      freeCancelUntil: freeCancel((f as { freeCancelUntil?: string }).freeCancelUntil),
    }));
  }
  for (const l of itin.lodging ?? []) {
    const d = date(l.checkIn);
    if (!d || !l.name?.trim()) continue;
    const point = coordinatesToPoint(l.coordinates);
    items.push(compact({
      id: l.id,
      kind: "stay" as const,
      title: l.name.trim().slice(0, 200),
      date: d,
      endDate: date(l.checkOut),
      ...(l.checkInTime && /^\d{2}:\d{2}$/.test(l.checkInTime) ? { checkInTime: l.checkInTime } : {}),
      address: text(l.address),
      lat: point?.lat,
      lng: point?.lng,
      phone: text(l.phone, 40),
      bookedOnSite: l.bookedOnSite ? true : undefined,
      photoUrl: shareId && sharedPhotoId(l.attachments) ? tripFileUrl(shareId, sharedPhotoId(l.attachments)!) : undefined,
      freeCancelUntil: freeCancel((l as { freeCancelUntil?: string }).freeCancelUntil),
    }));
  }
  for (const a of itin.activities ?? []) {
    const d = date(a.date);
    if (!d || !a.name?.trim()) continue;
    const point = coordinatesToPoint(a.coordinates);
    items.push(compact({
      id: a.id,
      kind: "activity" as const,
      title: a.name.trim().slice(0, 200),
      date: d,
      startTime: clock(a.startTime),
      // App 2.1.19 F-054: an explicit end time saved on the stop, when the trip holds one.
      endTime: clock((a as { endTime?: string }).endTime),
      durationMins: typeof a.durationMins === "number" && a.durationMins > 0 ? Math.round(a.durationMins) : undefined,
      address: text(a.address),
      lat: point?.lat,
      lng: point?.lng,
      phone: text(a.phone, 40),
      href: safeHref(a.href),
      bookedOnSite: a.bookedOnSite ? true : undefined,
      freeCancelUntil: freeCancel((a as { freeCancelUntil?: string }).freeCancelUntil),
    }));
  }
  return items.sort((x, y) => sortKey(x).localeCompare(sortKey(y)) || (x.id < y.id ? -1 : 1));
}

export type NativeTripOptions = {
  shareId: string;
  kind: "i" | "t";
  timeZone: string;
  syncedAt?: string;
  /** The clock `nextItem` is chosen against. Injectable for tests; defaults to the real time. */
  now?: Date;
  /** The organizer's home IANA zone, when the trip or profile holds one. Not held today, so the route passes none. */
  homeTimeZone?: string;
  /** NAT-073: the trip owner, to mark the organizer among the travelers. */
  ownerEmail?: string | null;
};

export type NativeTripContext = {
  now?: Date;
  /** Needed for `nextItem.deepLink`; without it there is no nextItem. */
  shareId?: string;
  kind?: "i" | "t";
  homeTimeZone?: string;
  ownerEmail?: string | null;
};

/** The trip basics. Optional blocks are added by their own builders below. */
export function buildNativeTrip(itin: Itinerary, ctx: NativeTripContext = {}): NativeTrip | null {
  const startDate = date(itin.startDate);
  const endDate = date(itin.endDate);
  if (!startDate || !endDate) return null;
  const trip: NativeTrip = {
    title: text(itin.title, 200) ?? "Your trip",
    startDate,
    endDate,
    timeZone: "UTC",
    travelers: nativeTravelers(itin, ctx.ownerEmail, ctx.shareId),
    items: withItemZones(nativeItems(itin, ctx.shareId)),
  };
  const party = travelersOf(itin);
  const partyAdults = party.filter((p) => (p.kind ?? "adult") === "adult").length;
  const partyChildren = party.filter((p) => p.kind === "child").length;
  const partyBits = [
    partyAdults ? `${partyAdults} ${partyAdults === 1 ? "adult" : "adults"}` : "",
    partyChildren ? `${partyChildren} ${partyChildren === 1 ? "child" : "children"}` : "",
  ].filter(Boolean);
  if (partyBits.length) trip.familyMeta = partyBits.join(" · ");
  const cover = itin.coverPhoto;
  if (ctx.shareId && cover?.kind === "photo" && cover.id && cover.shared !== false) trip.coverPhotoUrl = tripFileUrl(ctx.shareId, cover.id);
  const budget = normalizeTripBudget(itin.budget);
  if (budget.length) trip.budgetTotals = budgetTotals(budget);
  const map = buildTripMap(itin);
  if (map) trip.map = map;
  const bookingFacts = buildBookingFacts(itin);
  if (bookingFacts) trip.bookingFacts = bookingFacts;
  const checkIn = buildCheckIn(itin);
  if (checkIn) trip.checkIn = checkIn;
  const quickLinks = buildQuickLinks(itin);
  if (quickLinks) trip.quickLinks = quickLinks;
  const support = buildSupport(itin);
  if (support) trip.support = support;
  if (isKnownZone(ctx.homeTimeZone)) trip.homeTimeZone = ctx.homeTimeZone;
  const liveStatus = nativeFlightLiveStatus(trip.items, itin.updatedAt);
  if (liveStatus) trip.liveStatus = liveStatus;
  attachTravelAndConflicts(itin, trip);
  if (ctx.shareId === SAMPLE_TRIP_CODE) trip.sampleMessages = sampleDemoMessages();
  const days = buildDays(itin, trip.items);
  if (days) trip.days = days;
  if (ctx.shareId) {
    const nextItem = buildNextItem(trip.items, ctx.now ?? new Date(), `${CANONICAL_ORIGIN}/${ctx.kind ?? "i"}/${encodeURIComponent(ctx.shareId)}/app`);
    if (nextItem) trip.nextItem = nextItem;
  }
  return trip;
}

export function buildNativeTripResponse(itin: Itinerary, opts: NativeTripOptions): NativeTripResponse | null {
  const trip = buildNativeTrip(itin, { now: opts.now, shareId: opts.shareId, kind: opts.kind, homeTimeZone: opts.homeTimeZone, ownerEmail: opts.ownerEmail });
  if (!trip) return null;
  trip.timeZone = opts.timeZone || "UTC";
  return {
    apiVersion: NATIVE_API_VERSION,
    kind: opts.kind,
    shareId: opts.shareId,
    syncedAt: opts.syncedAt ?? new Date().toISOString(),
    trip,
  };
}

/**
 * trip.liveStatus for flights the organizer marked canceled or reinstated.
 * Built from the items that survived redaction, so a flight another family
 * may not see never appears here. No live provider status is used (option c).
 */
export function nativeFlightLiveStatus(items: NativeItem[], updatedAt?: string): NativeTrip["liveStatus"] | undefined {
  const out: NonNullable<NativeTrip["liveStatus"]> = {};
  for (const item of items) {
    if (item.kind !== "flight" || typeof item.cancelled !== "boolean") continue;
    out[item.id] = compact({
      status: item.cancelled ? "Canceled" : "Scheduled",
      statusCode: item.cancelled ? "cancelled" : "scheduled",
      updatedAt: updatedAt && !Number.isNaN(Date.parse(updatedAt)) ? updatedAt : undefined,
    });
  }
  return Object.keys(out).length ? out : undefined;
}

function sampleDemoMessages() {
  const samples = TRIP_COPY.en.samples;
  return Object.entries(samples).flatMap(([channel, lines]) => lines.map((text, index) => ({
    id: channel + ":" + index,
    text,
    channel,
    sender: index === 0 ? "Miriam" : "David",
  })));
}

const planCache = new WeakMap<Itinerary, ReturnType<typeof buildItineraryDays>>();

function attachTravelAndConflicts(itin: Itinerary, trip: NativeTrip) {
  const safe = {
    ...itin,
    flights: itin.flights ?? [],
    lodging: itin.lodging ?? [],
    activities: itin.activities ?? [],
  };
  let plan = planCache.get(itin);
  if (!plan) {
    plan = buildItineraryDays(safe);
    planCache.set(itin, plan);
  }
  const byId = new Map(trip.items.map((item) => [item.id, item]));
  for (const day of plan) {
    day.activities.forEach((activity, index) => {
      const item = byId.get(activity.id);
      if (!item) return;
      const closedDays = closedDaysFor(activity.name);
      if (closedDays) item.closedDays = closedDays;
      const closedDayWarning = closedDayWarningFor(activity.name, activity.date);
      if (closedDayWarning) item.closedDayWarning = closedDayWarning;
      const method = travelMethodOf(activity);
      const previous = index > 0 ? day.activities[index - 1] : undefined;
      const minutes = activity.travelMinutesFromPrev && activity.travelMinutesFromPrev > 0 ? Math.round(activity.travelMinutesFromPrev) : undefined;
      const opening = index === 0 ? day.travelLegs.find((leg) => leg.kind === "arrive-airport" || leg.kind === "from-lodging") : undefined;
      item.travelMethod = minutes || opening ? method : "unknown";
      const legs: NonNullable<NativeItem["travelLegs"]> = [];
      if (minutes && previous) {
        legs.push({
          method,
          minutes,
          from: previous.name,
          to: activity.name,
          ...(previous.departureTime ? { departTime: previous.departureTime } : {}),
        });
      } else if (opening) {
        legs.push({
          method: opening.kind === "arrive-airport" ? method : method,
          minutes: Math.round(opening.minutes),
          from: day.startsFrom || opening.label.split("→")[0].trim(),
          to: activity.name,
          ...(day.startTime ? { departTime: day.startTime } : {}),
        });
      }
      if (legs.length) item.travelLegs = legs;
      if (activity.arrivesLate && activity.startTime && activity.arrivalTime) {
        item.conflict = { late: true, scheduledStart: activity.startTime, estimatedArrival: activity.arrivalTime };
        item.estimatedArrival = activity.arrivalTime;
      } else if (activity.arrivalTime) {
        item.estimatedArrival = activity.arrivalTime;
      }
    });
  }
  for (const item of trip.items) {
    if (item.kind === "flight" && !item.travelMethod) item.travelMethod = "flight";
  }
}
