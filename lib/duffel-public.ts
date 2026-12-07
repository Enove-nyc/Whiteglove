/**
 * Whether Duffel — the booking engine that would make White Glove the seller —
 * may be used by anybody but the owner.
 *
 * AVRAHAM'S RULE (7 December 2026): public booking goes only through the free
 * affiliate partners — Kayak, Stay22 and Travelpayouts. Duffel must not be used
 * for public bookings yet. So:
 *
 *  - The public site (/, /find/*, /book) never had Duffel on it, and still
 *    does not: flight searches open Kayak or Aviasales (Travelpayouts).
 *  - Every Duffel API route refuses on the server unless the caller is an
 *    admin, or the owner's booking-password session on the booking host.
 *    Guest passes and a booking host opened with PRIVATE_BOOKING_PUBLIC are
 *    refused.
 *  - This switch is the one way to lift that, and it is OFF unless the server
 *    sets WGI_DUFFEL_PUBLIC_BOOKING to 1, true or on. It cannot be flipped from
 *    a browser. Do not set it until Avraham says Duffel goes public — see
 *    "Duffel public booking" in docs/paid-upgrades-later.md.
 */
export function duffelPublicBookingEnabled(): boolean {
  const value = (process.env.WGI_DUFFEL_PUBLIC_BOOKING ?? "").trim().toLowerCase();
  return value === "1" || value === "true" || value === "on";
}

export const DUFFEL_NOT_PUBLIC_MESSAGE =
  "In-site flight booking is not open to the public. Compare flights with our booking partners instead.";

/** Where a person turned away from Duffel booking goes instead. */
export const PARTNER_FLIGHTS_HREF = "https://www.whitegloveitineraries.com/find/flights";
