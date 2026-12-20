import { isValidAccessToken, sameOrigin } from "@/lib/secure-access";
import { getBookingOrigin, hasBookingAccess } from "@/lib/private-booking";
import { DUFFEL_NOT_PUBLIC_MESSAGE, canUseDuffelOnBookingHost } from "@/lib/duffel-public";

type GuardedRequest = {
  cookies: { get(name: string): { value: string } | undefined };
  headers: { get(name: string): string | null };
};

/**
 * The shared booking session can reach only the routes that explicitly opt in.
 *
 * WHO MAY USE DUFFEL on the booking host is decided in one place:
 * canUseDuffelOnBookingHost in lib/duffel-public.ts (Avraham, 7 December 2026:
 * public booking goes only through the free affiliate partners — Kayak, Stay22,
 * Travelpayouts). book.whitegloveitineraries.com is the private agency
 * dashboard and stays fully working for an admin session, the owner's
 * booking-password session, and guest-pass sessions. Every Duffel route calls
 * this, so refusing is done on the server, not by hiding a button.
 */
export async function duffelRefusal(
  request: GuardedRequest,
  { write = true, privateBooking = false } = {},
): Promise<{ error: string; status: number } | null> {
  const origin = getBookingOrigin(request.headers);
  if (origin) {
    if (!privateBooking || !(await hasBookingAccess(request))) {
      return { error: "Flight booking is not available here.", status: 404 };
    }
    if (!(await canUseDuffelOnBookingHost(request))) {
      return { error: DUFFEL_NOT_PUBLIC_MESSAGE, status: 403 };
    }
    if (write && request.headers.get("origin") !== origin) {
      return { error: "That request did not come from this site.", status: 403 };
    }
    return null;
  }
  if (!isValidAccessToken("admin", request.cookies.get("white_glove_admin")?.value)) {
    return { error: "Flight booking is not available here.", status: 404 };
  }
  if (write && !sameOrigin(request)) {
    return { error: "That request did not come from this site.", status: 403 };
  }
  return null;
}
