import { explainDuffelError } from "@/lib/duffel-error";
import { NextResponse, type NextRequest } from "next/server";
import { duffelRefusal } from "@/lib/duffel-guard";
import { duffelBearer } from "@/lib/duffel-token";
import { flightDateProblem } from "@/lib/date-range";
import { resolveEndpoint } from "@/lib/flight-endpoint";
import { defaultFlightFilters, filterFlightResults, timeBand, type FlightOption } from "@/lib/duffel-flight-results";
import { rateLimit, requesterKey } from "@/lib/rate-limit";
import { redact } from "@/lib/redact";

const duffelUrl = "https://api.duffel.com/air/offer_requests";

/**
 * What Duffel actually said, turned into something a person can act on.
 *
 * This used to be one line — "Duffel could not complete this flight search
 * right now" — with Duffel's own reply thrown away unread. Every failure looked
 * identical: a token for the wrong environment, an expired token, a route with
 * no test data behind it, a rate limit. There was no way to tell them apart
 * from the screen, and no way to fix any of them.
 *
 * Duffel's errors are well made: each carries a title, a message and a code.
 * They are passed through, redacted, with the fix added for the ones that are
 * easy to hit.
 */


type Carrier = { name?: string; iata_code?: string; logo_symbol_url?: string; logo_lockup_url?: string };
type RawSegment = { origin?: { iata_code?: string; name?: string; terminal?: string }; destination?: { iata_code?: string; name?: string; terminal?: string }; departing_at?: string; arriving_at?: string; duration?: string; marketing_carrier?: Carrier; operating_carrier?: Carrier; marketing_carrier_flight_number?: string; aircraft?: { name?: string; iata_code?: string }; passengers?: { baggages?: { type?: string; quantity?: number }[] }[] };

export async function POST(request: NextRequest) {
  const refused = await duffelRefusal(request, { privateBooking: true });
  if (refused) return NextResponse.json({ message: refused.error }, { status: refused.status });


  const access = duffelBearer(request.headers);
  if (!access.ok) return NextResponse.json({ message: access.message, detail: access.detail }, { status: 503 });
  const token = access.token;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ message: "Invalid flight search." }, { status: 400 });
  const passengerCount = body.passengerCount ?? 1;
  if (!Number.isInteger(passengerCount) || passengerCount < 1 || passengerCount > 9) return NextResponse.json({ message: "Choose 1 to 9 adult travelers." }, { status: 400 });
  const { origin: submittedOrigin, destination: submittedDestination, departureDate, returnDate, maxConnections, cabin, departureTime } = body;
  // A city with several airports resolves to its IATA metropolitan code, so
  // Duffel searches all of them in one request. See lib/flight-endpoint.ts.
  const originPlace = resolveEndpoint(submittedOrigin);
  const destinationPlace = resolveEndpoint(submittedDestination);
  const airportCode = (value: unknown) => resolveEndpoint(value)?.code ?? "";
  const origin = originPlace?.code ?? ""; const destination = destinationPlace?.code ?? "";
  const multiCitySlices = Array.isArray(body.slices) ? body.slices.map((slice: { origin?: unknown; destination?: unknown; departureDate?: unknown }) => ({ origin: airportCode(slice.origin), destination: airportCode(slice.destination), departure_date: String(slice.departureDate ?? "") })) : null;
  if (multiCitySlices && (multiCitySlices.length < 2 || multiCitySlices.length > 6 || !multiCitySlices.every((slice: { origin: string; destination: string; departure_date: string }) => /^[A-Z]{3}$/.test(slice.origin) && /^[A-Z]{3}$/.test(slice.destination) && /^\d{4}-\d{2}-\d{2}$/.test(slice.departure_date)))) return NextResponse.json({ message: "Complete each multi-city flight with airports from the list and a departure date." }, { status: 400 });
  if (!multiCitySlices && (![origin, destination].every((value) => /^[A-Z]{3}$/.test(value)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(departureDate)))) return NextResponse.json({ message: "Choose an airport from the list, or enter a valid three-letter airport code." }, { status: 400 });
  if (!multiCitySlices && returnDate && (!/^\d{4}-\d{2}-\d{2}$/.test(String(returnDate)) || returnDate <= departureDate)) return NextResponse.json({ message: "Your return date must be after your departure date." }, { status: 400 });
  const past = multiCitySlices
    ? multiCitySlices.map((slice: { departure_date: string }) => flightDateProblem(slice.departure_date)).find(Boolean)
    : flightDateProblem(String(departureDate), returnDate ? String(returnDate) : undefined);
  if (past) return NextResponse.json({ message: past }, { status: 400 });

  const slices = multiCitySlices ?? [{ origin, destination, departure_date: departureDate }, ...(returnDate ? [{ origin: destination, destination: origin, departure_date: returnDate }] : [])];
  const limited = await rateLimit("duffel-search:" + requesterKey(request.headers), { limit: 12, windowSeconds: 60 });
  if (!limited.ok) return NextResponse.json({ message: "Too many searches. Please wait a moment." }, { status: 429 });
  let response: Response;
  try {
    response = await fetch(duffelUrl, { method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json", "Duffel-Version": "v2", Authorization: `Bearer ${token}` }, body: JSON.stringify({ data: { slices, passengers: Array.from({ length: passengerCount }, () => ({ type: "adult" })), cabin_class: ["economy", "premium_economy", "business", "first"].includes(cabin) ? cabin : "economy", max_connections: [0, 1, 2].includes(Number(maxConnections)) ? Number(maxConnections) : 2, return_offers: true } }), cache: "no-store", signal: AbortSignal.timeout(30000) });
  } catch {
    return NextResponse.json({ message: "The flight search timed out or could not connect. Please try again." }, { status: 504 });
  }
  if (!response.ok) {
    const errorBody = await response.text().catch(() => "");
    const explained = explainDuffelError(response.status, errorBody);
    // Redacted on the way out: Duffel quotes the request back on some refusals,
    // and the access token must never reach a browser. See lib/redact.ts.
    return NextResponse.json(
      { message: redact(explained.message), detail: explained.detail ? redact(explained.detail) : undefined },
      { status: 502 },
    );
  }
  const result = await response.json();
  const mapped: FlightOption[] = (result.data?.offers ?? []).map((offer: { id: string; total_amount: string; total_currency: string; expires_at?: string; conditions?: { refund_before_departure?: { allowed?: boolean }; change_before_departure?: { allowed?: boolean } }; slices?: Array<{ duration?: string; segments?: RawSegment[] }> }) => {
    const detailedSlices = (offer.slices ?? []).map((slice) => ({ duration: slice.duration, segments: (slice.segments ?? []).map((segment) => {
      const carrier = segment.marketing_carrier ?? segment.operating_carrier;
      const carrierCode = carrier?.iata_code ?? "";
      const number = segment.marketing_carrier_flight_number ?? "";
      const bags = (type: string) => segment.passengers?.length && segment.passengers.every(p => Array.isArray(p.baggages))
        ? Math.min(...segment.passengers.map(p => p.baggages!.filter(b => b.type === type).reduce((sum, b) => sum + (b.quantity ?? 0), 0)))
        : undefined;
      return { checkedBags: bags("checked"), carryOnBags: bags("carry_on"), origin: segment.origin?.iata_code ?? origin, originName: segment.origin?.name, originTerminal: segment.origin?.terminal, destination: segment.destination?.iata_code ?? destination, destinationName: segment.destination?.name, destinationTerminal: segment.destination?.terminal, departingAt: segment.departing_at ?? "", arrivingAt: segment.arriving_at ?? "", duration: segment.duration, airline: carrier?.name ?? "Airline", airlineLogo: carrier?.logo_symbol_url ?? carrier?.logo_lockup_url, flightNumber: number ? `${carrierCode}${number}` : carrierCode, aircraft: segment.aircraft?.name ?? segment.aircraft?.iata_code, operatingCarrier: segment.operating_carrier?.name };
    }) }));
    const segments = detailedSlices.flatMap((slice) => slice.segments); const first = segments[0];
    const route = detailedSlices.map((slice) => `${slice.segments[0]?.origin ?? origin} → ${slice.segments.at(-1)?.destination ?? destination}`).join(" · ");
    return { id: offer.id, passengerCount, airline: first?.airline ?? "Airline", airlineLogo: first?.airlineLogo, route, departure: first?.departingAt ?? "", stops: detailedSlices.reduce((total, slice) => total + Math.max(0, slice.segments.length - 1), 0), totalAmount: offer.total_amount, totalCurrency: offer.total_currency, expiresAt: offer.expires_at, refundable: offer.conditions?.refund_before_departure?.allowed, changeable: offer.conditions?.change_before_departure?.allowed, slices: detailedSlices };
  });
  const flights = filterFlightResults(mapped.filter(flight => {
    const band = timeBand(flight.departure);
    return !departureTime || departureTime === "any" || departureTime === band || (departureTime === "morning" && band === "night");
  }), defaultFlightFilters);
  // Say what was actually searched. Somebody who typed "London" should be told
  // all five airports were covered — otherwise the natural assumption is that
  // one of them was picked for them, which is exactly what used to happen.
  const wholeCity = [originPlace, destinationPlace].filter((p) => p?.wholeCity);
  const searchedNote = wholeCity.length
    ? ` Searched every airport in ${wholeCity.map((p) => `${p!.label.replace(" — all airports", "")} (${p!.airports.join(", ")})`).join(" and ")}.`
    : "";
  return NextResponse.json({
    message: flights.length
      ? `${flights.length} flight options found.${searchedNote}`
      : `No flight options were returned for those dates.${searchedNote}`,
    flights,
    searched: { origin: originPlace?.label, destination: destinationPlace?.label },
  });
}
