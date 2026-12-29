/**
 * THE NATIVE APP CONTRACT: GET /api/native/v1/trips/{shareId}
 *
 * The one file WGI App Builder copies into the React Native app
 * (com.whitegloveitineraries.family 2.0.0). Keep it dependency-free: no
 * imports, plain JSON shapes only, so it can be copied as-is.
 *
 * THE RULES THE APP RELIES ON
 * - Every field below `trip` basics is OPTIONAL. The app hides a card until
 *   its field is present, so a field ships the day it is filled reliably.
 * - A field we cannot fill from real trip data is LEFT OUT. It is never sent
 *   empty-but-present as a placeholder, and never filled with guessed data
 *   (no geocoding, no invented times, no invented partners).
 * - Unknown fields must be ignored by the app; new optional fields can be
 *   added at any time without a version bump. Removing or renaming a field
 *   needs /api/native/v2/.
 * - Responses are `cache-control: private, no-store`. An `ETag` is sent;
 *   `If-None-Match` with the same value returns 304 with no body.
 *
 * ERRORS (JSON body `{ error, code }`, both the same string)
 * - 404 `not_found`        unknown code, or a code this caller may not open
 * - 401 `signin_required`  a "self" code (the owner's own phone) without sign-in
 * - 410 `link_expired`     the organizer stopped or replaced this link; the app
 *                          shows "This trip link has expired; ask your
 *                          organizer for a new one" and keeps nothing new
 * - 429 `rate_limited`     too many requests; `retryAfter` seconds
 *
 * AUTH TODAY: the share code in the path is the read credential, exactly like
 * the website's /i/{shareId} link. A share code reads; it never posts.
 *
 * AUTH LATER (identity, not built yet): `Authorization: Bearer <access token>`.
 * Identity tokens will be PER TRAVELER PER TRIP. One phone can hold several
 * trips and several travelers, and each (trip, traveler) pair is its own token
 * family: its own short-lived access token and its own rotating refresh token,
 * redeemed, refreshed and revoked independently (POST
 * /api/native/v1/identity/{redeem,refresh,revoke}). Revoking one family never
 * signs the phone out of another trip. The participant id is owned by the
 * server; the app never sends or mints one.
 */

export const NATIVE_API_VERSION = 1 as const;

/** YYYY-MM-DD, in the trip's own calendar (no time zone conversion). */
export type NativeDate = string;
/** HH:MM, 24-hour, local to the place it happens. */
export type NativeClock = string;

export type NativeTripResponse = {
  apiVersion: typeof NATIVE_API_VERSION;
  /** "i" = whole-trip link, "t" = one traveler's own link. */
  kind: "i" | "t";
  shareId: string;
  /** ISO timestamp of when the server built this payload. Not part of the ETag. */
  syncedAt: string;
  trip: NativeTrip;
  /**
   * Only with a traveler Bearer token: that traveler's own wallet, the same one the website opens.
   * key = the website's wallet key ("traveler:<id>"); scope = SHA-256 hex of key (the x-wallet-scope / ?scope= value).
   */
  wallet?: { key: string; scope: string };
};

export type NativeTrip = {
  title: string;
  startDate: NativeDate;
  endDate: NativeDate;
  /** IANA zone the trip is read in ("UTC" when the trip has no coordinates yet). */
  timeZone: string;
  /** First names only. Never email, phone, notes or surnames. */
  travelers: NativeTraveler[];
  /** Party line for the summary card, e.g. "2 adults · 3 children". */
  familyMeta?: string;
  /** N-01: trip cover photo, /api/trip-file URL, only when the cover is a photo. */
  coverPhotoUrl?: string;
  /** Everything on the plan, in date/time order. */
  items: NativeItem[];
  /** Sample trip only: the demo chat, so the app can search the same messages as the website. */
  sampleMessages?: { id: string; text: string; channel: string; sender: string }[];
  /** Read-only budget totals per currency, only when the organizer entered a budget. */
  budgetTotals?: NativeBudgetTotal[];
  /** F-032 / F-033. Only stops with coordinates we already hold. */
  map?: NativeMap;
  /** F-011. Per booked item, facts we actually hold (reference, provider). */
  bookingFacts?: NativeBookingFact[];
  /** F-012. Airline web check-in links and windows; stay check-in dates. */
  checkIn?: NativeCheckIn;
  /** F-023. Official airline pages (check-in, baggage, manage booking). */
  quickLinks?: NativeQuickLink[];
  /** F-014. Who to contact about each booked item. */
  support?: NativeSupport[];
  /**
   * F-039. IANA zone of the organizer's home, only when the trip or the
   * organizer's profile holds one. Today neither does, so it is not sent yet.
   */
  homeTimeZone?: string;
  /**
   * App 2.1.7. Flight status by flight item id, from what the organizer marked:
   * canceled flights say "Canceled" / "cancelled", reinstated ones "Scheduled".
   * Absent when no flight on the trip was ever marked.
   */
  liveStatus?: Record<string, { status: string; statusCode?: string; updatedAt?: string }>;
  /**
   * F-035 / F-039. One entry per trip day that has something to say (a place,
   * a zone, tonight's stay or a tomorrow hint). Days with nothing are left out;
   * look a day up by `date`. Absent when no day has anything.
   */
  days?: NativeDay[];
  /**
   * F-035. The next timed flight or activity at the moment the payload was
   * built (`syncedAt`). A snapshot: the app recomputes from `items` as its own
   * clock moves and uses this when it has nothing fresher. Absent when nothing
   * is upcoming, or when an item with no known zone could be the earlier one.
   */
  nextItem?: NativeNextItem;
};

export type NativeDay = {
  date: NativeDate;
  /** Where the traveler ends this day. Only from our airport table's city names; absent otherwise. */
  city?: string;
  country?: string;
  /**
   * IANA zone the traveler is in at the end of this day: the zone of the last
   * located event (flight departure or arrival, activity, tonight's stay).
   * Absent when we hold no zone for the day, or when two zones meet on the day
   * and the order of events is not known.
   */
  timeZone?: string;
  /** Present only on a day whose zone has a different UTC offset than the previous day's. */
  timeZoneChange?: NativeTimeZoneChange;
  /** The lodging that covers the night after this day (check-in <= day < check-out). */
  tonightStay?: NativeTonightStay;
  /** The first flight or activity of the next trip day. */
  tomorrowPreview?: NativeTomorrowPreview;
};

export type NativeTimeZoneChange = {
  /** The previous day's zone. */
  from: string;
  /** This day's zone. */
  to: string;
  /** Offset of `to` minus offset of `from`, in minutes, at midday UTC on this date. Never 0. */
  offsetChangeMinutes: number;
  /** The flight that lands this day in the new zone, when exactly one does. */
  itemId?: string;
};

export type NativeTonightStay = {
  /** NativeItem.id of the stay. */
  itemId: string;
  name: string;
  address?: string;
  checkIn: NativeDate;
  checkOut: NativeDate;
  confirmation?: string;
  phone?: string;
  /** Google Maps URL (free URL scheme, no key) from the saved coordinates, else from name + address. */
  mapUrl?: string;
  lat?: number;
  lng?: number;
  /** IANA zone of the property, when it has saved coordinates. */
  timeZone?: string;
};

export type NativeTomorrowPreview = {
  itemId: string;
  kind: NativeItemKind;
  title: string;
  startTime?: NativeClock;
  startLocal?: string;
  timeZone?: string;
};

export type NativeNextItem = {
  id: string;
  kind: "flight" | "activity";
  title: string;
  /** Local start with the UTC offset, e.g. "2027-03-03T09:00:00+01:00". */
  startLocal: string;
  /** IANA zone `startLocal` is read in. */
  timeZone: string;
  endLocal?: string;
  endTimeZone?: string;
  address?: string;
  lat?: number;
  lng?: number;
  /** Flights: IATA codes. */
  from?: string;
  to?: string;
  /** Universal link that opens this trip in the app (https://www.whitegloveitineraries.com/{i|t}/{shareId}/app). */
  deepLink: string;
  /** Not populated yet: trip data holds no gate or terminal. Reserved so the app can show it the day it exists. */
  gate?: string;
  terminal?: string;
  /** Not populated yet: no live flight-status source is attached. Reserved. */
  lastChecked?: string;
};

export type NativeTraveler = {
  id: string;
  firstName: string;
  kind?: "adult" | "child" | "infant";
  /** NAT-073: true when this traveler is the trip organizer, so the app never offers a per-person call to them. */
  isOrganizer: boolean;
  /** N-13: shared member photo, /api/trip-file URL, only when one is set. */
  photoUrl?: string;
};

export type NativeItemKind = "flight" | "stay" | "activity";

export type NativeItem = {
  id: string;
  kind: NativeItemKind;
  title: string;
  /** Flights: departure date. Stays: check-in date. Activities: the day. */
  date: NativeDate;
  /** Stays: check-out date. Flights: arrival date when it differs. */
  endDate?: NativeDate;
  startTime?: NativeClock;
  endTime?: NativeClock;
  durationMins?: number;
  address?: string;
  lat?: number;
  lng?: number;
  phone?: string;
  /** An official or booking link the organizer attached. */
  href?: string;
  /** Flights only. IATA airport codes. */
  from?: string;
  to?: string;
  via?: string[];
  airline?: string;
  flightNo?: string;
  /** N-08: shared hotel photo for a stay. */
  photoUrl?: string;
  /** F-005: free-cancellation deadline, YYYY-MM-DD, when the booking has one. */
  freeCancelUntil?: string;
  /** True when the item was booked through whitegloveitineraries.com. */
  bookedOnSite?: boolean;
  /**
   * Flights only (app 2.1.6). true: the organizer marked the flight canceled.
   * false: it was canceled and is flying again (reinstated, app 2.1.7).
   * Absent: never marked, which says nothing either way.
   */
  cancelled?: boolean;
  /** F-030: arrival terminal, when known. */
  arrivalTerminal?: string;
  /** F-030: baggage belt, when known. */
  baggageBelt?: string;
  /**
   * F-039. IANA zone of the place the item STARTS: the departure airport for a
   * flight, the property for a stay, the stop for an activity. Taken only from
   * our airport table or the coordinates the planner saved; absent when we
   * hold neither. Never guessed from an address or a city name.
   */
  timeZone?: string;
  /** Flights only. IANA zone of the arrival airport. Absent means unknown, NOT "same as timeZone". Stays and activities end in `timeZone`. */
  endTimeZone?: string;
  /**
   * F-039. Start as local wall time WITH the zone's UTC offset on that date,
   * e.g. "2027-03-03T09:00:00+01:00". Present only when `startTime` and the
   * zone are both known. `new Date(startLocal)` is the exact instant.
   */
  startLocal?: string;
  /**
   * Flights: the arrival (endDate/endTime in `endTimeZone`). Activities: start +
   * durationMins, or an explicit endTime (2.1.19), in `timeZone`. Same format as startLocal. Absent when any
   * input is missing. Stays never have one (no check-in/out clock time held).
   */
  endLocal?: string;
  /** Entered start, HH:MM. Null when none was entered. Never filled from a route estimate. */
  scheduledStart?: string | null;
  /** Computed arrival, HH:MM. Null when the route did not compute one. */
  estimatedArrival?: string | null;
  travelMinutes?: number | null;
  /** Stays: entered check-in clock, or null when not provided. */
  checkInTime?: string | null;
  isEstimate?: boolean;
  conflict?: { late: boolean; scheduledStart: string; estimatedArrival: string } | null;
  /** How the traveler reaches this stop. Car is a driving estimate. */
  travelMethod?: "walk" | "ferry" | "train" | "car" | "transfer" | "flight" | "unknown";
  /** Weekdays this place is closed, 0 = Sunday through 6 = Saturday. Absent when unknown. */
  closedDays?: number[];
  /** Present when this item's date is one of its closed days. */
  closedDayWarning?: { text: string; day: string; reason: string };
  /** Legs into this stop, from the same day plan the website reads. */
  travelLegs?: { method: "walk" | "ferry" | "train" | "car" | "transfer" | "flight" | "unknown"; minutes: number; from: string; to: string; departTime?: string }[];
  start?: { date: string; time: string | null; timeZone?: string; dayOffset: number; nextDay: boolean };
  end?: { date: string; time: string | null; timeZone?: string; dayOffset: number; nextDay: boolean } | null;
  airportReminder?: {
    beAtAirportBy: string;
    travelMinutes: number | null;
    leaveBy: string | null;
    label: "be-at-airport" | "leave-by";
    leadMinutes: number;
    date: string;
    dayOffset: number;
    text: string;
  };
};


export type NativeBudgetTotal = { currency: string; estimated: number; actual: number };

export type NativeMapStopKind = "stay" | "activity" | "airport";

export type NativeMapStop = {
  /** Unique within the payload: `${itemId}@${day}` (+ `:dep`/`:arr` for airports). */
  id: string;
  /** The item this pin belongs to (NativeItem.id). */
  itemId: string;
  name: string;
  lat: number;
  lng: number;
  day: NativeDate;
  /** 0-based order within the day. */
  order: number;
  kind: NativeMapStopKind;
};

export type NativeRouteLink = {
  day: NativeDate;
  /** Google Maps directions URL (free URL scheme, no API key). Start + up to 9 stops. */
  url: string;
  /** 1-based part number when a day needed several links (long day, or split at a flight). */
  part: number;
  /** The stop ids this link covers, in order. */
  stopIds: string[];
};

export type NativeMap = {
  /** Present only when at least one stop has coordinates. */
  stops: NativeMapStop[];
  /** Absent when no day has two located stops in a row (nothing to route). */
  routeLinks?: NativeRouteLink[];
};

export type NativeBookingFact = {
  itemId: string;
  kind: "flight" | "stay";
  title: string;
  /** Booking reference / confirmation number, exactly as entered. */
  confirmation?: string;
  /** Who provides the service: the airline or the property. */
  provider?: string;
  /** True when booked through whitegloveitineraries.com. */
  bookedOnSite?: boolean;
  /*
   * Not sent yet (no reliable source in the trip data today): bookedVia
   * (affiliate partner), paid, stillDue, deposit, included / notIncluded,
   * chargeCurrency, chargeDate. They arrive with the F-011 facts editor.
   */
};

export type NativeFlightCheckIn = {
  itemId: string;
  airline: string;
  /** IATA designator, e.g. "DL". */
  airlineCode: string;
  /** Official check-in page. Opens in the browser; we never check in for anyone. */
  url?: string;
  /** Hours before departure web check-in usually opens, from our airline table. */
  opensHoursBefore?: number;
  /** Local time at the departure airport, "YYYY-MM-DDTHH:MM", when departure time is known. */
  opensAtLocal?: string;
  /** IANA zone of the departure airport, when known. */
  opensAtTimeZone?: string;
  /** The reference to have ready. */
  confirmation?: string;
};

export type NativeStayCheckIn = {
  itemId: string;
  name: string;
  date: NativeDate;
  checkOutDate: NativeDate;
  confirmation?: string;
  /*
   * Not sent: the property's check-in clock time. Trip data holds only the
   * date; it arrives when stays carry a time.
   */
};

export type NativeCheckIn = {
  flights?: NativeFlightCheckIn[];
  stays?: NativeStayCheckIn[];
};

export type NativeQuickLinkKind = "check-in" | "baggage" | "manage-booking" | "help" | "website";

export type NativeQuickLink = {
  /** Airline IATA code the link belongs to. */
  airlineCode: string;
  airline: string;
  kind: NativeQuickLinkKind;
  label: string;
  url: string;
  /** Item ids this link applies to. */
  itemIds: string[];
};

export type NativeSupport = {
  itemId: string;
  kind: "flight" | "stay" | "activity";
  /** Who handles change / cancel / refund for this item. */
  handledBy: "airline" | "property" | "venue";
  name: string;
  phone?: string;
  url?: string;
  /** The reference to quote. */
  reference?: string;
};

export type NativeErrorCode = "not_found" | "signin_required" | "link_expired" | "rate_limited";

export type NativeErrorResponse = { error: NativeErrorCode; code: NativeErrorCode; retryAfter?: number };
