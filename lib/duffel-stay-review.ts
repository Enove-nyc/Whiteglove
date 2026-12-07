import { formatStayAddress } from "@/lib/duffel-stays";

type Money = { total_amount?: string; total_currency?: string; tax_amount?: string; tax_currency?: string; fee_amount?: string; fee_currency?: string; due_at_accommodation_amount?: string; due_at_accommodation_currency?: string; deposit_amount?: string; deposit_currency?: string };
type RawRate = Money & { id?: string; name?: string; board_type?: string; payment_type?: string; expires_at?: string; conditions?: { title?: string; description?: string }[]; cancellation_timeline?: { before?: string; refund_amount?: string; currency?: string }[]; available_payment_methods?: string[][]; benefits?: { title?: string; description?: string }[] };
type RawRoom = { name?: string; rates?: RawRate[]; beds?: { type?: string; count?: number }[] };
type RawStay = Money & { id?: string; reference?: string; confirmed_at?: string; guests?: unknown[]; guest_types?: unknown[]; check_in_date?: string; check_out_date?: string; rooms?: number; accommodation?: { name?: string; description?: string; location?: { address?: Parameters<typeof formatStayAddress>[0] }; rooms?: RawRoom[]; check_in_information?: { check_in_after_time?: string; check_in_before_time?: string; check_out_before_time?: string }; key_collection?: { instructions?: string } } };

const amount = (value?: string, currency?: string) => value !== null && value !== undefined && currency ? `${currency} ${value}` : undefined;

export function mapStayReview(raw: RawStay) {
  const hotel = raw.accommodation;
  return {
    id: raw.id ?? "",
    bookingReference: raw.reference, confirmedAt: raw.confirmed_at,
    guestCount: (raw.guests ?? raw.guest_types)?.length,
    name: hotel?.name ?? "",
    description: hotel?.description,
    address: formatStayAddress(hotel?.location?.address),
    checkIn: raw.check_in_date,
    checkOut: raw.check_out_date,
    roomCount: raw.rooms,
    checkInAfter: hotel?.check_in_information?.check_in_after_time,
    checkInBefore: hotel?.check_in_information?.check_in_before_time,
    checkOutBefore: hotel?.check_in_information?.check_out_before_time,
    keyCollection: hotel?.key_collection?.instructions,
    total: amount(raw.total_amount, raw.total_currency),
    tax: amount(raw.tax_amount, raw.tax_currency),
    fee: amount(raw.fee_amount, raw.fee_currency),
    dueAtProperty: amount(raw.due_at_accommodation_amount, raw.due_at_accommodation_currency),
    deposit: amount(raw.deposit_amount, raw.deposit_currency),
    rates: (hotel?.rooms ?? []).flatMap(room => (room.rates ?? []).filter(rate => rate.id).map(rate => ({
      id: rate.id!,
      room: room.name || "Room",
      name: rate.name || "Rate",
      board: rate.board_type,
      paymentType: rate.payment_type,
      expiresAt: rate.expires_at,
      total: amount(rate.total_amount, rate.total_currency),
      tax: amount(rate.tax_amount, rate.tax_currency),
      fee: amount(rate.fee_amount, rate.fee_currency),
      dueAtProperty: amount(rate.due_at_accommodation_amount, rate.due_at_accommodation_currency),
      cancellation: (rate.cancellation_timeline ?? []).map(item => ({ before: item.before, refund: amount(item.refund_amount,item.currency) })),
      conditions: (rate.conditions ?? []).map(item => [item.title,item.description].filter(Boolean).join(": ")),
      benefits: (rate.benefits ?? []).map(item => [item.title,item.description].filter(Boolean).join(": ")),
      cardAllowed: (rate.available_payment_methods ?? []).some(method => Array.isArray(method) && method.includes("card")),
      balanceAllowed: (rate.available_payment_methods ?? []).some(method => Array.isArray(method) && method.includes("balance")),
    }))),
  };
}
export type StayReview = ReturnType<typeof mapStayReview>;
