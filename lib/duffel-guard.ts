import { isValidAccessToken, sameOrigin } from "@/lib/secure-access";
import { bookingAccessKind, getBookingOrigin, hasBookingAccess } from "@/lib/private-booking";
import { DUFFEL_NOT_PUBLIC_MESSAGE, duffelPublicBookingEnabled } from "@/lib/duffel-public";

type GuardedRequest = {
  cookies: { get(name: string): { value: string } | undefined };
  headers: { get(name: string): string | null };
};

/**
 * The shared booking session can reach only the routes that explicitly opt in.
 *
 * WHO MAY USE DUFFEL (decided by Avraham, 7 December 2026: public booking goes
 * only through the free affiliate partners — Kayak, Stay22, Travelpayouts):
 *  - an admin session, on any host;
 *  - the owner's booking-password session on the booking host;
 *  - nobody else, unless WGI_DUFFEL_PUBLIC_BOOKING is switched on (default off).
 * Every Duffel route calls this, so refusing is done on the server, not by
 * hiding a button.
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
    // Avraham, 7 December 2026: Duffel is not for public booking yet. Only the
    // owner's own booking-password session reaches it here; guest passes and a
    // host opened with PRIVATE_BOOKING_PUBLIC are refused until the flag is on.
    if (!duffelPublicBookingEnabled() && (await bookingAccessKind(request)) !== "owner") {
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
