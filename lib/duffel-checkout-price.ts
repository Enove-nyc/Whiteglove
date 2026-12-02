import { bookingSignature, equalBookingValue } from "@/lib/private-booking";

export type CheckoutPrice = {
  offerId: string;
  amount: string;
  currency: string;
  baseAmount: string;
  baseCurrency: string;
  expires: number;
  paymentCardId: string;
};

export async function signCheckoutPrice(price: CheckoutPrice) {
  const payload = Buffer.from(JSON.stringify(price)).toString("base64url");
  const signature = await bookingSignature("flight-price:" + payload);
  return signature ? payload + "." + signature : null;
}

export async function readCheckoutPrice(token: unknown, offerId: string): Promise<CheckoutPrice | null> {
  if (typeof token !== "string" || token.length > 3000) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;
  const expected = await bookingSignature("flight-price:" + payload);
  if (!expected || !equalBookingValue(signature, expected)) return null;
  try {
    const price = JSON.parse(Buffer.from(payload, "base64url").toString()) as CheckoutPrice;
    return price.offerId === offerId && Number.isFinite(price.expires) && price.expires > Date.now() ? price : null;
  } catch { return null; }
}
