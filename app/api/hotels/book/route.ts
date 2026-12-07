import { NextResponse, type NextRequest } from "next/server";
import { duffelRefusal } from "@/lib/duffel-guard";
import { duffelBearer } from "@/lib/duffel-token";
import { duffelApiHeaders } from "@/lib/duffel-api";
import { mapStayReview } from "@/lib/duffel-stay-review";
import { claimFlightBooking, releaseFlightBooking } from "@/lib/duffel-booking-attempt";
import { classifyDuffelOrderFailure, testBookingDiagnostic, testDiagnosticFields } from "@/lib/duffel-book-diagnostic";
import { stayBookingPayment } from "@/lib/duffel-order-payment";

/** Stays review testing only. Live card bookings remain disabled until Duffel
 * approves the integration and the actual business information is confirmed. */
export async function POST(request: NextRequest) {
  const refused = await duffelRefusal(request, { privateBooking: true });
  if (refused) return NextResponse.json({ message: refused.error }, { status: refused.status });
  const access = duffelBearer(request.headers);
  if (!access.ok || access.kind !== "test") return NextResponse.json({ message: "Hotel checkout is available only in Duffel test mode until go-live approval." }, { status: 403 });
  const body = await request.json().catch(() => null);
  const { quoteId, guests, email, phone, total } = body ?? {};
  const valid = (value: unknown) => typeof value === "string" && value.trim().length > 0 && value.length <= 200;
  if (typeof quoteId !== "string" || !/^quo_[A-Za-z0-9_-]{1,100}$/.test(quoteId) || !Array.isArray(guests) || !guests.length || guests.length > 16 || !guests.every(guest => valid(guest?.given_name) && valid(guest?.family_name)) || !valid(email) || !valid(phone)) {
    return NextResponse.json({ message: "Complete the guest details before booking." }, { status: 400 });
  }
  try {
    const current = await fetch(`https://api.duffel.com/stays/quotes/${quoteId}`, { headers:duffelApiHeaders(access.token),cache:"no-store",signal:AbortSignal.timeout(20000) });
    const raw = (await current.json()).data;
    if (!current.ok || !raw) return NextResponse.json({ message:"The hotel quote has expired." },{status:409});
    const quote = mapStayReview(raw);
    if (quote.id !== quoteId || quote.guestCount !== guests.length || !quote.total || quote.total !== total || !quote.rates.some(rate => rate.balanceAllowed && rate.paymentType === "pay_now")) return NextResponse.json({ message:"This test quote cannot be paid from the Duffel balance. Check a new quote." },{status:409});
  } catch { return NextResponse.json({message:"The quote could not be verified."},{status:502}); }
  const claim = await claimFlightBooking(quoteId, { headers: request.headers, tokenKind: access.kind });
  if (claim !== "claimed") {
    const duplicate = claim === "duplicate";
    return NextResponse.json({
      status: duplicate ? "pending" : "unavailable",
      message: duplicate ? "This test quote has already been submitted. Check Duffel's test dashboard." : "Booking storage is unavailable.",
      ...(duplicate ? testDiagnosticFields(access.kind, testBookingDiagnostic("duplicate-claim")) : {}),
    }, { status: duplicate ? 202 : 503 });
  }
  try {
    const payment = stayBookingPayment(access.kind, null);
    const response = await fetch("https://api.duffel.com/stays/bookings",{method:"POST",headers:duffelApiHeaders(access.token,{"x-duffel-device-ip":request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "127.0.0.1","x-duffel-device-user-agent":request.headers.get("user-agent") ?? "White Glove Itineraries"}),cache:"no-store",signal:AbortSignal.timeout(45000),body:JSON.stringify({data:{quote_id:quoteId,guests:guests.map(guest=>({given_name:guest.given_name.trim(),family_name:guest.family_name.trim()})),email,phone_number:phone,...(payment ? { payment } : {})}})});
    const result = await response.json().catch(()=>null);
    if (access.kind === "test" && response.status >= 400 && response.status < 500) {
      await releaseFlightBooking(quoteId);
      return NextResponse.json({
        status: "not_booked",
        message: "Duffel did not book this stay. Nothing was charged. You can try again.",
        quoteId,
        ...testDiagnosticFields("test", testBookingDiagnostic("duffel-error", response.status, result)),
      }, { status: 409 });
    }
    if (response.status===202 || !response.ok || result?.data?.status!=="confirmed" || !result.data.id) {
      const cause = classifyDuffelOrderFailure(response.status, result?.data, false);
      return NextResponse.json({status:"pending",message:"The test booking outcome needs confirmation in the Duffel dashboard. Do not submit it again.",quoteId,requestId:response.headers.get("x-request-id"),...testDiagnosticFields(access.kind, testBookingDiagnostic(cause, response.status, result))},{status:202});
    }
    return NextResponse.json({status:"confirmed",testMode:true,booking:mapStayReview(result.data)});
  } catch {
    return NextResponse.json({status:"pending",message:"The request was submitted but its outcome is unknown. Check the Duffel test dashboard.",quoteId,...testDiagnosticFields(access.kind, testBookingDiagnostic("network"))},{status:202});
  }
}
