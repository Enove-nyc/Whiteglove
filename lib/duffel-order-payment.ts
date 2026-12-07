/**
 * What Duffel is asked to charge for one flight order.
 *
 * A test token pays the offer total from Duffel's test balance. Duffel Cards
 * is not available on every test account, and a card payment there fails
 * before a ticket can be tried. A live token stays a card payment, with the
 * signed checkout amount and the bank's verification session.
 */

export type FlightCardPayment = {
  type: "card";
  currency: string;
  amount: string;
  three_d_secure_session_id: string;
};

export type FlightBalancePayment = {
  type: "balance";
  currency: string;
  amount: string;
};

/** A Duffel money amount: digits, optional fraction, and greater than zero. */
export function isPositiveDecimal(value: unknown): value is string {
  return typeof value === "string" && /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value) && Number(value) > 0;
}

export function flightOrderPayment(
  kind: "test" | "live",
  offer: { total_amount?: string; total_currency?: string },
  card: { currency: string; amount: string; threeDSecureSessionId: string } | null,
): FlightCardPayment | FlightBalancePayment | null {
  if (kind === "test") {
    if (!isPositiveDecimal(offer.total_amount) || !/^[A-Z]{3}$/.test(offer.total_currency ?? "")) return null;
    return { type: "balance", currency: offer.total_currency!, amount: offer.total_amount };
  }
  if (!card) return null;
  return {
    type: "card",
    currency: card.currency,
    amount: card.amount,
    three_d_secure_session_id: card.threeDSecureSessionId,
  };
}

/**
 * Duffel Stays test bookings are paid from the balance by leaving `payment`
 * off the request. A card booking is the bank session, and that object is
 * unchanged. The stays route still refuses a live token until go-live.
 */
export function stayBookingPayment(
  kind: "test" | "live",
  cardSessionId: string | null,
): { three_d_secure_session_id: string } | undefined {
  if (kind === "test") return undefined;
  if (!cardSessionId) throw new Error("A live stay booking needs a card session.");
  return { three_d_secure_session_id: cardSessionId };
}
