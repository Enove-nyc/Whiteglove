import { flightManageAccessPath } from "@/lib/duffel-manage-link";
import { NextResponse, type NextRequest } from "next/server";
import { recordFailedAttempt, tooManyAttempts } from "@/lib/access-attempts";
import {
  BOOKING_COOKIE, createBookingSession, getBookingOrigin,
} from "@/lib/private-booking";

export async function POST(request: NextRequest) {
  const origin = getBookingOrigin(request.headers);
  if (!origin || request.headers.get("origin") !== origin) {
    return new NextResponse(null, { status: 403 });
  }
  const form = await request.formData().catch(() => null);
  const token = form?.get("booking");
  const managePath = flightManageAccessPath(token);
  function accessRedirect(reason: "locked" | "invalid") {
    const target = new URL("/private-booking/access", origin!);
    target.searchParams.set(reason, "1");
    if (managePath && typeof token === "string") target.searchParams.set("booking", token);
    return NextResponse.redirect(target, 303);
  }
  // Eight wrong tries in 15 minutes from one connection locks it out for the
  // rest of the window — the same rule as the admin sign-in.
  if (await tooManyAttempts(request, "booking")) {
    return accessRedirect("locked");
  }
  const submitted = form?.get("password");
  const session = typeof submitted === "string"
    ? await createBookingSession(request.headers, submitted).catch(() => undefined)
    : null;
  if (session === undefined) return new NextResponse("Booking sign-in is temporarily unavailable.", { status: 503 });
  if (!session) {
    await recordFailedAttempt(request, "booking");
    return accessRedirect("invalid");
  }
  const response = NextResponse.redirect(managePath ? new URL(managePath, origin) : new URL("/private-booking", origin), 303);
  response.cookies.set(BOOKING_COOKIE, session.value, {
    httpOnly: true, secure: true, sameSite: "strict", path: "/", maxAge: session.maxAge,
  });
  return response;
}
