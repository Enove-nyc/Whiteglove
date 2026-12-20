/**
 * Whether Duffel — the booking engine that would make White Glove the seller —
 * may be used on a request that is not a signed-in private session.
 *
 * AVRAHAM'S RULE (7 December 2026): public booking goes only through the free
 * affiliate partners — Kayak, Stay22 and Travelpayouts. Duffel must not be used
 * for public bookings yet. So:
 *
 *  - The public site (/, /find/*, /book) never had Duffel on it, and still
 *    does not: flight searches open Kayak or Aviasales (Travelpayouts).
 *  - book.whitegloveitineraries.com is Avraham's private agency dashboard
 *    (WGI Agency Builder, PR #522). It stays fully working. An admin
 *    session, the owner's booking-password session, and guest-pass sessions
 *    may use Duffel there. Guest passes are password-gated, so they are not
 *    public.
 *  - A host opened to anyone with PRIVATE_BOOKING_PUBLIC=true, and no such
 *    session, is refused — as is anything else that is not authenticated.
 *  - WGI_DUFFEL_PUBLIC_BOOKING=1 is the one way to lift that, and it is OFF
 *    unless the server sets it to 1, true or on. It cannot be flipped from a
 *    browser. Do not set it until Avraham says Duffel goes public — see
 *    "Duffel public booking" in docs/paid-upgrades-later.md.
 *
 * The whole allow/deny decision for the booking host is
 * canUseDuffelOnBookingHost, below. lib/duffel-guard.ts calls it. Every
 * Duffel route goes through that guard, so refusing is done on the server,
 * not by hiding a button.
 */

import { isValidAccessToken } from "@/lib/secure-access";
import {
  BOOKING_COOKIE,
  BOOKING_ORIGIN,
  bookingGuestPassOrigin,
  bookingIsPublic,
  bookingPassword,
  bookingSignature,
  equalBookingValue,
  getBookingOrigin,
} from "@/lib/private-booking";
import {
  BOOKING_GUEST_KEY,
  BOOKING_PASSWORD_KEY,
  bookingStorage,
  bookingStorageConfigured,
} from "@/lib/private-booking-storage";

type BookingRequest = {
  cookies: { get(name: string): { value: string } | undefined };
  headers: { get(name: string): string | null };
};

export function duffelPublicBookingEnabled(): boolean {
  const value = (process.env.WGI_DUFFEL_PUBLIC_BOOKING ?? "").trim().toLowerCase();
  return value === "1" || value === "true" || value === "on";
}

export const DUFFEL_NOT_PUBLIC_MESSAGE =
  "In-site flight booking is not open to the public. Compare flights with our booking partners instead.";

/** Where a person turned away from Duffel booking goes instead. */
export const PARTNER_FLIGHTS_HREF = "https://www.whitegloveitineraries.com/find/flights";

export type BookingAccessKind = "owner" | "guest" | "public" | null;

async function storedPassword() {
  return bookingStorageConfigured() ? bookingStorage<string | null>("GET", BOOKING_PASSWORD_KEY) : null;
}

/**
 * The kind of session the cookie proves, or null. Ignores PRIVATE_BOOKING_PUBLIC.
 * Kept here, not in lib/private-booking.ts, so that file stays as it is on base.
 */
async function sessionCookieKind(request: BookingRequest): Promise<"owner" | "guest" | null> {
  const origin = getBookingOrigin(request.headers);
  if (!origin) return null;
  const cookie = request.cookies.get(BOOKING_COOKIE)?.value ?? "";
  const match = /^(g\.)?(\d{10})\.([a-f0-9]{64})$/.exec(cookie);
  if (!match || Number(match[2]) <= Date.now() / 1000) return null;
  const [, guestSession, expires, supplied] = match;
  try {
    let signature: string | null;
    if (guestSession) {
      if (!bookingGuestPassOrigin(origin)) return null;
      const guest = await bookingStorage<string | null>("GET", BOOKING_GUEST_KEY);
      if (!guest?.startsWith(expires + ".")) return null;
      signature = await bookingSignature(`guest-access:${guest}`);
    } else {
      const password = (origin === BOOKING_ORIGIN ? await storedPassword() : null) ?? bookingPassword();
      if (!password) return null;
      signature = await bookingSignature(`access:${expires}:${password}`);
    }
    return signature !== null && equalBookingValue(supplied, signature) ? (guestSession ? "guest" : "owner") : null;
  } catch {
    return null;
  }
}

/**
 * WHO is behind a valid booking session, not just whether there is one.
 *
 * "owner" holds the booking password. "guest" came in on a one-time guest
 * pass (cookie prefixed `g.`). "public" means the whole host was opened with
 * PRIVATE_BOOKING_PUBLIC, so nobody is identified at all.
 */
export async function bookingAccessKind(request: BookingRequest): Promise<BookingAccessKind> {
  const kind = await sessionCookieKind(request);
  if (kind) return kind;
  return bookingIsPublic(request.headers) ? "public" : null;
}

/**
 * Whether this request may use Duffel on the booking host
 * (book.whitegloveitineraries.com — Avraham's private agency dashboard,
 * owned by WGI Agency Builder, PR #522).
 *
 * Allowed: an admin session, the owner's booking-password session, and
 * guest-pass sessions. Guest passes are password-gated, so they are not
 * public.
 *
 * Refused: a host opened to anyone with PRIVATE_BOOKING_PUBLIC=true and no
 * such session, and anything else that is not authenticated.
 *
 * WGI_DUFFEL_PUBLIC_BOOKING=1 opens everything (default off).
 *
 * Agency Builder will add a `getAgencyAgentSession(request)` check from
 * lib/agency-session.ts inside this function in their step 3.
 */
export async function canUseDuffelOnBookingHost(request: BookingRequest): Promise<boolean> {
  if (duffelPublicBookingEnabled()) return true;
  if (isValidAccessToken("admin", request.cookies.get("white_glove_admin")?.value)) return true;
  // Agency Builder will add a `getAgencyAgentSession(request)` check from
  // lib/agency-session.ts here in their step 3.
  const kind = await bookingAccessKind(request);
  return kind === "owner" || kind === "guest";
}
