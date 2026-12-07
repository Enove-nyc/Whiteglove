/**
 * One Duffel test-mode order: search, confirm the price, book with balance.
 *
 * The guard runs before any network call. A live token, a missing token, or
 * anything that is not duffel_test_ stops the run. DUFFEL_ACCESS_TOKEN is
 * never read here.
 */

import { DUFFEL_API_ORIGIN, duffelApiHeaders } from "@/lib/duffel-api";
import { inspectDuffelToken } from "@/lib/duffel-token";
import { cleanKey } from "@/lib/api-key";

export type DuffelSmokeReport =
  | { ok: false; stopped: "refused"; reason: string }
  | { ok: false; stopped: "failed"; step: "search" | "price" | "book"; status?: number; requestId?: string; offerId?: string; reason: string }
  | { ok: false; stopped: "pending"; step: "book"; offerId: string; requestId?: string; orderId?: string; reason: string }
  | { ok: true; stopped: "confirmed"; bookingReference: string; orderId: string; amount: string; currency: string; offerId: string; requestId?: string };

type Offer = {
  id?: string;
  total_amount?: string;
  total_currency?: string;
  passenger_identity_documents_required?: boolean;
  passengers?: Array<{ id?: string }>;
  owner?: { name?: string };
};

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const REFUSED_LIVE = "Refusing to run. The token is a live Duffel token. This smoke test does not call Duffel with a live token.";
const REFUSED_OTHER = "Refusing to run. Set DUFFEL_TEST_ACCESS_TOKEN to a token that starts with duffel_test_. This script does not read DUFFEL_ACCESS_TOKEN.";

export function redactDuffelSecrets(text: string): string {
  return text.replace(/duffel_(?:live|test)_[0-9A-Za-z_-]+/g, "[redacted]");
}

/** Pure guard. Does not read the environment and does not call Duffel. */
export function guardDuffelSmokeToken(raw: string | undefined): { ok: true; token: string } | { ok: false; stopped: "refused"; reason: string } {
  const cleaned = cleanKey(raw) ?? "";
  const kind = inspectDuffelToken(cleaned || raw).kind;
  if (kind === "live") return { ok: false, stopped: "refused", reason: REFUSED_LIVE };
  if (kind !== "test" || !cleaned) return { ok: false, stopped: "refused", reason: REFUSED_OTHER };
  return { ok: true, token: cleaned };
}

/** A departure 45 days ahead, so the smoke search is not in the past. */
export function smokeDepartureDate(now: Date): string {
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 45));
  return day.toISOString().slice(0, 10);
}

export function pickSmokeOffer(offers: Offer[]): Offer | undefined {
  const usable = offers.filter((offer) => offer.id && offer.total_amount && offer.total_currency && offer.passengers?.[0]?.id);
  return usable.find((offer) => !offer.passenger_identity_documents_required) ?? usable[0];
}

function money(value: unknown): value is string {
  return typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value);
}

function currency(value: unknown): value is string {
  return typeof value === "string" && /^[A-Z]{3}$/.test(value);
}

export function smokeOrderBody(offer: Offer): Record<string, unknown> | null {
  const passengerId = offer.passengers?.[0]?.id;
  if (!offer.id || !money(offer.total_amount) || !currency(offer.total_currency) || !passengerId) return null;
  const passenger: Record<string, unknown> = {
    id: passengerId,
    title: "mr",
    gender: "m",
    given_name: "Amelia",
    family_name: "Earhart",
    born_on: "1990-01-15",
    email: "smoke@example.com",
    phone_number: "+442080160509",
  };
  if (offer.passenger_identity_documents_required) {
    passenger.identity_documents = [{
      type: "passport",
      unique_identifier: "123456789",
      issuing_country_code: "US",
      expires_on: "2030-01-01",
    }];
  }
  return {
    data: {
      type: "instant",
      selected_offers: [offer.id],
      payments: [{ type: "balance", currency: offer.total_currency, amount: offer.total_amount }],
      passengers: [passenger],
    },
  };
}

function duffelErrorReason(status: number, body: string): string {
  let said = "";
  try {
    const first = (JSON.parse(body) as { errors?: Array<{ title?: string; message?: string; code?: string }> }).errors?.[0];
    said = [first?.code, first?.title, first?.message].filter(Boolean).join(" — ");
  } catch {
    said = "";
  }
  const detail = said || "Duffel sent no explanation.";
  return redactDuffelSecrets(`Duffel returned HTTP ${status}. ${detail}`);
}

async function readBody(response: Response): Promise<{ json: { data?: Offer & { booking_reference?: string; payment_status?: { awaiting_payment?: boolean }; offers?: Offer[] } }; text: string }> {
  const text = await response.text();
  try {
    return { json: JSON.parse(text) as { data?: Offer & { booking_reference?: string; payment_status?: { awaiting_payment?: boolean }; offers?: Offer[] } }, text };
  } catch {
    return { json: {}, text };
  }
}

export function formatDuffelSmokeReport(report: DuffelSmokeReport): string {
  const lines = ["Duffel smoke test"];
  if (report.stopped === "refused") {
    lines.push(report.reason);
  } else if (report.stopped === "failed") {
    lines.push(`Stopped: failed at ${report.step}`);
    if (report.status) lines.push(`HTTP ${report.status}`);
    if (report.requestId) lines.push(`Request id: ${report.requestId}`);
    if (report.offerId) lines.push(`Offer: ${report.offerId}`);
    lines.push(report.reason);
    lines.push("No further Duffel call was made. Check this request id in the Duffel test dashboard before trying again.");
  } else if (report.stopped === "pending") {
    lines.push("Stopped: pending");
    lines.push(`Offer: ${report.offerId}`);
    if (report.orderId) lines.push(`Order id: ${report.orderId}`);
    if (report.requestId) lines.push(`Request id: ${report.requestId}`);
    lines.push(report.reason);
    lines.push("Do not run the smoke test again until the Duffel test dashboard shows a final outcome for this offer. A second run can create another order.");
  } else {
    lines.push("Result: confirmed");
    lines.push(`Booking reference: ${report.bookingReference}`);
    lines.push(`Order id: ${report.orderId}`);
    lines.push(`Price: ${report.currency} ${report.amount}`);
    lines.push(`Offer: ${report.offerId}`);
    if (report.requestId) lines.push(`Request id: ${report.requestId}`);
    lines.push("This is a test-mode order paid from the Duffel test balance. It does not charge a real card.");
  }
  return redactDuffelSecrets(lines.join("\n"));
}

export async function runDuffelTestSmoke(
  rawToken: string | undefined,
  options?: { fetch?: FetchLike; now?: () => Date },
): Promise<DuffelSmokeReport> {
  const guard = guardDuffelSmokeToken(rawToken);
  if (!guard.ok) return guard;

  const fetchImpl = options?.fetch ?? fetch;
  const departure = smokeDepartureDate((options?.now ?? (() => new Date()))());
  const headers = duffelApiHeaders(guard.token) as Record<string, string>;

  let searchResponse: Response;
  try {
    searchResponse = await fetchImpl(`${DUFFEL_API_ORIGIN}/air/offer_requests`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        data: {
          slices: [{ origin: "LHR", destination: "JFK", departure_date: departure }],
          passengers: [{ type: "adult" }],
          cabin_class: "economy",
          return_offers: true,
        },
      }),
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    return { ok: false, stopped: "failed", step: "search", reason: "The flight search did not finish. No order was submitted." };
  }
  const searchBody = await readBody(searchResponse);
  const searchRequestId = searchResponse.headers.get("x-request-id") ?? undefined;
  if (!searchResponse.ok) {
    return { ok: false, stopped: "failed", step: "search", status: searchResponse.status, requestId: searchRequestId, reason: duffelErrorReason(searchResponse.status, searchBody.text) };
  }
  const offer = pickSmokeOffer(searchBody.json.data?.offers ?? []);
  if (!offer?.id) {
    return { ok: false, stopped: "failed", step: "search", status: searchResponse.status, requestId: searchRequestId, reason: `Duffel returned no bookable offer for LHR to JFK on ${departure}. No order was submitted.` };
  }

  let priceResponse: Response;
  try {
    priceResponse = await fetchImpl(`${DUFFEL_API_ORIGIN}/air/offers/${encodeURIComponent(offer.id)}`, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    return { ok: false, stopped: "failed", step: "price", offerId: offer.id, reason: "The price check did not finish. No order was submitted." };
  }
  const priceBody = await readBody(priceResponse);
  const priceRequestId = priceResponse.headers.get("x-request-id") ?? undefined;
  const priced = priceBody.json.data;
  if (!priceResponse.ok || !priced || priced.id !== offer.id || !money(priced.total_amount) || !currency(priced.total_currency)) {
    return {
      ok: false,
      stopped: "failed",
      step: "price",
      status: priceResponse.status,
      requestId: priceRequestId,
      offerId: offer.id,
      reason: priceResponse.ok ? "Duffel did not return a price for that offer. No order was submitted." : duffelErrorReason(priceResponse.status, priceBody.text),
    };
  }
  const orderBody = smokeOrderBody({ ...offer, ...priced, id: offer.id, total_amount: priced.total_amount, total_currency: priced.total_currency });
  if (!orderBody) {
    return { ok: false, stopped: "failed", step: "price", offerId: offer.id, requestId: priceRequestId, reason: "The priced offer was missing a passenger or an amount. No order was submitted." };
  }

  let orderResponse: Response;
  try {
    orderResponse = await fetchImpl(`${DUFFEL_API_ORIGIN}/air/orders`, {
      method: "POST",
      headers: { ...headers, "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify(orderBody),
      signal: AbortSignal.timeout(45000),
    });
  } catch {
    return {
      ok: false,
      stopped: "pending",
      step: "book",
      offerId: offer.id,
      reason: "The order request did not finish. Duffel may still have created a test order. Check the Duffel test dashboard for this offer before running the smoke test again.",
    };
  }
  const orderBodyRead = await readBody(orderResponse);
  const requestId = orderResponse.headers.get("x-request-id") ?? undefined;
  const order = orderBodyRead.json.data;
  const awaiting = order?.payment_status?.awaiting_payment === true;
  if (orderResponse.status === 202 || orderResponse.status >= 500 || awaiting) {
    return {
      ok: false,
      stopped: "pending",
      step: "book",
      offerId: offer.id,
      orderId: order?.id,
      requestId,
      reason: "Duffel has not confirmed this order. It may still ticket. Wait until the test dashboard shows confirmed or failed before any new attempt.",
    };
  }
  if (!orderResponse.ok || !order?.id || !order.booking_reference) {
    return { ok: false, stopped: "failed", step: "book", status: orderResponse.status, requestId, offerId: offer.id, reason: duffelErrorReason(orderResponse.status, orderBodyRead.text) };
  }
  return {
    ok: true,
    stopped: "confirmed",
    bookingReference: order.booking_reference,
    orderId: order.id,
    amount: priced.total_amount,
    currency: priced.total_currency,
    offerId: offer.id,
    requestId,
  };
}
