import { isPreviewBookingHost } from "@/lib/private-booking";
import { NextResponse, type NextRequest } from "next/server";
import { duffelRefusal } from "@/lib/duffel-guard";
import { duffelBearer } from "@/lib/duffel-token";
import { duffelApiHeaders } from "@/lib/duffel-api";
import { signCheckoutPrice, type CheckoutPrice } from "@/lib/duffel-checkout-price";
import { rateLimit, requesterKey } from "@/lib/rate-limit";

export async function POST(request: NextRequest) {
  const refused = await duffelRefusal(request, { privateBooking: true });
  if (refused) return NextResponse.json({ message: refused.error }, { status: refused.status });
  if (isPreviewBookingHost(request.headers)) return NextResponse.json({ message: "Preview review does not contact Duffel." }, { status: 503 });
  const limit = await rateLimit("flight-price:" + requesterKey(request.headers), { limit: 20, windowSeconds: 60 });
  if (!limit.ok) return NextResponse.json({ message: "Please wait before requesting another price." }, { status: 429 });
  const access = duffelBearer(request.headers);
  if (!access.ok) return NextResponse.json({ message: access.message }, { status: 503 });
  const body = await request.json().catch(() => null);
  const { offerId, cardId } = body ?? {};
  if (typeof offerId !== "string" || !/^off_[A-Za-z0-9_-]{1,100}$/.test(offerId) || typeof cardId !== "string" || !/^[A-Za-z0-9_-]{1,120}$/.test(cardId)) {
    return NextResponse.json({ message: "Select a flight and verify a card first." }, { status: 400 });
  }
  try {
    const response = await fetch(`https://api.duffel.com/air/offers/${encodeURIComponent(offerId)}/actions/price`, {
      method: "POST", headers: duffelApiHeaders(access.token), cache: "no-store",
      body: JSON.stringify({ data: { intended_payment_methods: [{ type: "card", card_id: cardId }], intended_services: [] } }),
      signal: AbortSignal.timeout(25000),
    });
    const data = (await response.json().catch(() => null))?.data;
    const card = data?.intended_payment_methods?.find((method: { type: string; card_id?: string }) => method.type === "card" && method.card_id === cardId);
    const money = (value: unknown) => typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value);
    const currency = (value: unknown) => typeof value === "string" && /^[A-Z]{3}$/.test(value);
    if (!response.ok || data?.id !== offerId || !money(card?.charge_amount) || !currency(card?.charge_currency) || !money(data.total_amount) || !currency(data.total_currency)) {
      return NextResponse.json({ message: "The final card price could not be confirmed. Please search again or use a different card." }, { status: 409 });
    }
    const offerExpiry = Date.parse(data.expires_at ?? "");
    const expires = Math.min(Date.now() + 5 * 60 * 1000, Number.isFinite(offerExpiry) ? offerExpiry : Infinity);
    if (expires <= Date.now()) return NextResponse.json({ message: "This fare has expired. Please search again." }, { status: 409 });
    const price: CheckoutPrice = { offerId, amount: card.charge_amount, currency: card.charge_currency, baseAmount: data.total_amount, baseCurrency: data.total_currency, expires, paymentCardId: cardId };
    const priceToken = await signCheckoutPrice(price);
    if (!priceToken) return NextResponse.json({ message: "Secure checkout is unavailable." }, { status: 503 });
    return NextResponse.json({ amount: price.amount, currency: price.currency, expires, priceToken });
  } catch {
    return NextResponse.json({ message: "The airline did not return a final price. Please try again." }, { status: 502 });
  }
}
