import { NextResponse, type NextRequest } from "next/server";
import { duffelRefusal } from "@/lib/duffel-guard";
import { readCheckoutPrice } from "@/lib/duffel-checkout-price";
import { claimFlightBooking, releaseFlightBooking } from "@/lib/duffel-booking-attempt";
import { classifyDuffelOrderFailure, testBookingDiagnostic, testDiagnosticFields, type TestBookingCause } from "@/lib/duffel-book-diagnostic";
import { sendFlightBookingConfirmation, sendPendingFlightAlert } from "@/lib/email";
import { flightOrderPayment } from "@/lib/duffel-order-payment";
import { duffelBearer, duffelLiveBookingAllowed } from "@/lib/duffel-token";

import { DUFFEL_API_ORIGIN, duffelApiHeaders } from "@/lib/duffel-api";
import { createFlightManageLink } from "@/lib/duffel-manage-link";
import { bookingSignature, getBookingOrigin, isBookingHost, isPreviewBookingHost } from "@/lib/private-booking";

type Traveler = { firstName?: string; lastName?: string; email?: string; bornOn?: string; title?: string; gender?: string; phone?: string; passportNumber?: string; passportCountry?: string; passportExpires?: string };

const duffelHeaders = (token: string, request?: Request) => ({
  Accept: "application/json",
  "Content-Type": "application/json",
  "Duffel-Version": "v2",
  Authorization: `Bearer ${token}`,
  ...(request ? {
    "x-duffel-device-ip": request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "127.0.0.1",
    "x-duffel-device-user-agent": request.headers.get("user-agent") ?? "White Glove Itineraries checkout",
  } : {}),
});

export async function POST(request: NextRequest) {
  const refused = await duffelRefusal(request, { privateBooking: true });
  if (refused) return NextResponse.json({ message: refused.error }, { status: refused.status });
  if (isPreviewBookingHost(request.headers)) return NextResponse.json({ message: "Preview review does not contact Duffel." }, { status: 503 });


  const access = duffelBearer(request.headers);
  if (!access.ok) return NextResponse.json({ message: access.message, detail: access.detail }, { status: 503 });
  // The resolver already refuses a live token off the production hosts. This
  // second check is the booking itself: a live kind is sent only when this
  // request is allowed to book live.
  if (access.kind !== "test" && !duffelLiveBookingAllowed(request.headers)) {
    return NextResponse.json({ message: "This booking will not use a live Duffel token." }, { status: 403 });
  }
  const token = access.token;

  // A malformed body used to throw a raw SyntaxError here and 500 mid-booking;
  // treat it as the same missing-detail 400 as an incomplete one.
  const body = (await request.json().catch(() => null)) as { offerId?: string; threeDSecureSessionId?: string; traveler?: Traveler; travelers?: Traveler[]; priceToken?: string } | null;
  const { offerId, threeDSecureSessionId } = body ?? {};
  const travelers = Array.isArray(body?.travelers) ? body.travelers : body?.traveler ? [body.traveler] : [];
  const testBooking = access.kind === "test";
  if (!offerId || (!testBooking && !threeDSecureSessionId) || !travelers.length || travelers.length > 9 || travelers.some(traveler => !traveler || ![traveler.firstName, traveler.lastName, traveler.email, traveler.bornOn, traveler.title, traveler.gender, traveler.phone].every(value => typeof value === "string" && value.trim()))) {
    return NextResponse.json({ message: "Please complete every traveler detail before booking." }, { status: 400 });
  }

  const price = testBooking ? null : await readCheckoutPrice(body?.priceToken, offerId);
  if (!testBooking && !price) return NextResponse.json({ message: "Refresh the final card price and approve it before paying." }, { status: 409 });

  const offerResponse = await fetch(`https://api.duffel.com/air/offers/${encodeURIComponent(offerId)}`, { headers: duffelHeaders(token), cache: "no-store" });
  const offerGone = (status: number) => {
    const message = "This flight is no longer available. Please search again for a current price.";
    if (!testBooking) return NextResponse.json({ message }, { status: 409 });
    return NextResponse.json({ message, ...testDiagnosticFields("test", { cause: "offer_expired", duffelStatus: status }) }, { status: 409 });
  };
  if (!offerResponse.ok) return offerGone(offerResponse.status);
  const offer = (await offerResponse.json().catch(() => ({}))).data;
  // An offer response missing its data would otherwise throw on the next line
  // and 500 — read it as the flight no longer being available.
  if (!offer) return offerGone(offerResponse.status);
  if (!testBooking && (offer.total_currency !== price!.baseCurrency || Number(offer.total_amount) !== Number(price!.baseAmount))) {
    return NextResponse.json({ message: "The airline changed the fare. Request a new final price before paying." }, { status: 409 });
  }
  const payment = flightOrderPayment(
    access.kind,
    offer,
    testBooking || !price || !threeDSecureSessionId ? null : { currency: price.currency, amount: price.amount, threeDSecureSessionId },
  );
  if (!payment) return NextResponse.json({ message: "The fare could not be paid. Please search again." }, { status: 409 });
  if (!Array.isArray(offer.passengers) || offer.passengers.length !== travelers.length || offer.passengers.some((passenger: { id?: string }) => !passenger.id)) {
    return NextResponse.json({ message: "The number of travelers must match the selected fare. Please search again." }, { status: 400 });
  }
  if (offer.passenger_identity_documents_required && travelers.some(traveler => !traveler.passportNumber || !traveler.passportCountry || !traveler.passportExpires)) return NextResponse.json({ message: "This flight requires passport details for every traveler." }, { status: 422 });

  const passengers = travelers.map((traveler, index) => ({
    id: offer.passengers[index].id,
    given_name: traveler.firstName!.trim(), family_name: traveler.lastName!.trim(), email: traveler.email!.trim(), born_on: traveler.bornOn,
    title: traveler.title, gender: traveler.gender, phone_number: traveler.phone!.trim(),
    ...(traveler.passportNumber && traveler.passportCountry && traveler.passportExpires ? { identity_documents: [{ type: "passport", unique_identifier: traveler.passportNumber.trim(), issuing_country_code: traveler.passportCountry.trim().toUpperCase(), expires_on: traveler.passportExpires }] } : {}),
  }));
  let customerUserId: string | undefined;
  if (isBookingHost(request.headers) && (access.kind === "test" || process.env.DUFFEL_ASSISTANT_LIVE === "1")) {
    const customer = await fetch(`${DUFFEL_API_ORIGIN}/identity/customer/users`, {
      method: "POST",
      headers: duffelApiHeaders(token),
      cache: "no-store",
      body: JSON.stringify({ data: {
        email: passengers[0].email, given_name: passengers[0].given_name, family_name: passengers[0].family_name,
      } }),
    }).catch(() => null);
    if (customer?.ok) {
      const details = await customer.json().catch(() => null);
      customerUserId = details?.data?.id;
    }
  }
  const claim = await claimFlightBooking(offer.id, { headers: request.headers, tokenKind: access.kind });
  if (claim === "unavailable") return NextResponse.json({ status: "not_submitted", message: "Secure booking storage is unavailable. No booking was submitted. Try again later." }, { status: 503 });
  const pendingMessage = "The booking outcome needs confirmation. Do not book again or pay again. Please contact contact@whitegloveitineraries.com with your offer reference.";
  const bookingKind = access.kind;
  if (claim === "duplicate") return NextResponse.json({ status: "pending", message: pendingMessage, offerId: offer.id, ...testDiagnosticFields(bookingKind, testBookingDiagnostic("duplicate-claim")) }, { status: 202 });
  async function pending(requestId: string | undefined, cause: TestBookingCause, status?: number, body?: { errors?: Array<{ code?: unknown; type?: unknown }> } | null) {
    if (bookingKind === "live") await sendPendingFlightAlert(offer.id, requestId, passengers[0].email).catch(() => undefined);
    return NextResponse.json({ status: "pending", message: pendingMessage, offerId: offer.id, requestId, ...testDiagnosticFields(bookingKind, testBookingDiagnostic(cause, status, body)) }, { status: 202 });
  }
  let orderResponse: Response;
  try {
    orderResponse = await fetch("https://api.duffel.com/air/orders", {
      method: "POST", headers: duffelHeaders(token, request), cache: "no-store",
      body: JSON.stringify({ data: {
        type: "instant", selected_offers: [offer.id], passengers,
        ...(customerUserId ? { users: [customerUserId] } : {}),
        payments: [payment],
      } }),
      signal: AbortSignal.timeout(45000),
    });
  } catch {
    return pending(undefined, "network");
  }
  const result = await orderResponse.json().catch(() => ({}));
  const requestId = orderResponse.headers.get("x-request-id") ?? undefined;
  if (testBooking && orderResponse.status >= 400 && orderResponse.status < 500) {
    await releaseFlightBooking(offer.id);
    return NextResponse.json({
      status: "not_booked",
      message: "Duffel did not book this fare. Nothing was charged. You can try again.",
      offerId: offer.id,
      ...testDiagnosticFields("test", testBookingDiagnostic("duffel-error", orderResponse.status, result)),
    }, { status: 409 });
  }
  if (orderResponse.status === 202 || orderResponse.status >= 500 || !orderResponse.ok || !result.data?.id || !result.data?.booking_reference || result.data?.payment_status?.awaiting_payment === true) {
    // Do not imply nothing was charged when the supplier has not returned an
    // unambiguous confirmed reservation. Support must reconcile this attempt.
    return pending(requestId, classifyDuffelOrderFailure(orderResponse.status, result.data, false), orderResponse.status, result);
  }
  let assistantReceipt: string | undefined;
  if (customerUserId && result.data?.users?.includes(customerUserId)) {
    const expires = Math.floor(Date.now() / 1000) + 30 * 60;
    const payload = `${customerUserId}.${expires}`;
    const signature = await bookingSignature(`assistant:${payload}`).catch(() => null);
    if (signature) assistantReceipt = `${payload}.${signature}`;
  }
  const order = result.data;
  const itinerary = (order.slices ?? offer.slices ?? []).flatMap((slice: { segments?: Array<{ origin?: { iata_code?: string }; destination?: { iata_code?: string }; departing_at?: string; arriving_at?: string; marketing_carrier?: { name?: string }; marketing_carrier_flight_number?: string }> }) =>
    (slice.segments ?? []).map(segment => [segment.marketing_carrier?.name, segment.marketing_carrier_flight_number, `${segment.origin?.iata_code ?? ""} → ${segment.destination?.iata_code ?? ""}`, `${segment.departing_at ?? ""} – ${segment.arriving_at ?? ""}`].filter(Boolean).join(" ")));
  const origin = getBookingOrigin(request.headers);
  const manageUrl = origin ? await createFlightManageLink(origin, order.id, access.kind).catch(() => undefined) : undefined;
  const charged = testBooking ? { currency: offer.total_currency, amount: offer.total_amount } : price!;
  const receipt = { manageUrl, reference: order.booking_reference, orderId: order.id, total: `${charged.currency} ${charged.amount}`, itinerary, names: passengers.map(passenger => `${passenger.given_name} ${passenger.family_name}`) };
  const email = access.kind === "live" ? await sendFlightBookingConfirmation(passengers[0].email, receipt).catch(() => ({ ok: false })) : { ok: false };
  return NextResponse.json({ status: "confirmed", assistantReceipt, manageUrl, bookingReference: order.booking_reference, orderId: order.id, airline: order.owner?.name, totalAmount: charged.amount, totalCurrency: charged.currency, emailSent: email.ok, testMode: access.kind === "test", itinerary });
}
