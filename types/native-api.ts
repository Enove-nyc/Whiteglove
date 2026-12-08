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
};

export type NativeTrip = {
  title: string;
  startDate: NativeDate;
  endDate: NativeDate;
  /** IANA zone the trip is read in ("UTC" when the trip has no coordinates yet). */
  timeZone: string;
  /** First names only. Never email, phone, notes or surnames. */
  travelers: NativeTraveler[];
  /** Everything on the plan, in date/time order. */
  items: NativeItem[];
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
};

export type NativeTraveler = {
  id: string;
  firstName: string;
  kind?: "adult" | "child" | "infant";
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
  /** True when the item was booked through whitegloveitineraries.com. */
  bookedOnSite?: boolean;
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
