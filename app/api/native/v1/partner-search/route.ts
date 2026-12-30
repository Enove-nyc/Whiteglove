import { kayakUrl, searchProblem, type SearchShape } from "@/lib/kayak-search";
import { isProEmail } from "@/lib/pro";
import { proAviasalesSearchUrl, proTravelpayoutsConfigured } from "@/lib/pro-travelpayouts";
import { bearerOf, verifyAccessToken } from "@/lib/traveler-identity";
import { allezUrl, getYourGuideSearchUrl, stay22FromEnv } from "@/lib/stay22";

export const dynamic = "force-dynamic";

/**
 * Partner search links for the companion app (D-03, G18, F-057).
 *
 * Builds a Kayak or Stay22 address and returns it. No Duffel, and no
 * Travelpayouts (on hold). Nothing is booked here: the traveler finishes on
 * the partner site.
 *
 * GET or POST.
 *   kind=flights  origin, destination, departDate, returnDate?, trip=one-way|round-trip
 *   kind=hotels   destination, checkIn, checkOut, adults?
 *   kind=cars     destination, checkIn, checkOut
 *   kind=tours    destination
 * Answer: { ok: true, kind, partner, url } or { ok: false, error }.
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    },
  });
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

async function inputOf(request: Request): Promise<Record<string, unknown>> {
  const url = new URL(request.url);
  const fromQuery = Object.fromEntries(url.searchParams.entries());
  if (request.method !== "POST") return fromQuery;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return fromQuery;
  return { ...fromQuery, ...(body as Record<string, unknown>) };
}

function carUrl(destination: string, checkIn: string, checkOut: string): string {
  return "https://www.kayak.com/cars/" + encodeURIComponent(destination) + "/" + checkIn + "/" + checkOut;
}

async function answer(request: Request): Promise<Response> {
  const input = await inputOf(request);
  const kind = text(input.kind) || "flights";
  if (kind === "flights") {
    const origin = text(input.origin);
    const destination = text(input.destination);
    const departDate = text(input.departDate);
    const returnDate = text(input.returnDate);
    const trip = text(input.trip) === "round-trip" || returnDate ? "round-trip" : "one-way";
    if (!DATE.test(departDate)) return json({ ok: false, error: "Use a departure date like 2027-06-13." }, 400);
    const shape: SearchShape = trip === "round-trip"
      ? { trip: "round-trip", legs: [{ from: origin, to: destination, date: departDate }], ret: returnDate }
      : { trip: "one-way", legs: [{ from: origin, to: destination, date: departDate }] };
    if (trip === "round-trip" && !DATE.test(returnDate)) return json({ ok: false, error: "Use a return date like 2027-06-20." }, 400);
    const problem = searchProblem(shape);
    if (problem) return json({ ok: false, error: problem }, 400);
    const baseUrl = kayakUrl(shape, { nonstop: input.nonstop === true || input.nonstop === "1" });
    if (proTravelpayoutsConfigured()) {
      const bearer = bearerOf(request);
      if (bearer) {
        const verified = await verifyAccessToken(bearer).catch(() => null);
        if (verified?.ok && isProEmail(verified.value.accountEmail)) {
          const aviasalesUrl = proAviasalesSearchUrl({ origin, destination, departDate, returnDate: returnDate || undefined });
          if (aviasalesUrl) {
            return json({
              ok: true,
              kind,
              partner: "kayak",
              url: baseUrl,
              extraSources: [{ partner: "travelpayouts", label: "Aviasales", url: aviasalesUrl }],
            });
          }
        }
      }
    }
    return json({ ok: true, kind, partner: "kayak", url: baseUrl });
  }
  if (kind === "hotels") {
    const destination = text(input.destination);
    const checkIn = text(input.checkIn);
    const checkOut = text(input.checkOut);
    const adults = Math.max(1, Math.min(30, Number(input.adults) || 2));
    if (!destination) return json({ ok: false, error: "Enter a destination." }, 400);
    if (!DATE.test(checkIn) || !DATE.test(checkOut)) return json({ ok: false, error: "Use dates like 2027-06-13." }, 400);
    const settings = stay22FromEnv();
    const url = settings.aid
      ? allezUrl({ address: destination, checkin: checkIn, checkout: checkOut, adults }, settings)
      : "https://www.stay22.com/allez/roam?" + new URLSearchParams({ address: destination, checkin: checkIn, checkout: checkOut, adults: String(adults) }).toString();
    return json({ ok: true, kind, partner: "stay22", url });
  }
  if (kind === "cars") {
    const destination = text(input.destination);
    const checkIn = text(input.checkIn);
    const checkOut = text(input.checkOut);
    if (!destination) return json({ ok: false, error: "Enter a pickup place." }, 400);
    if (!DATE.test(checkIn) || !DATE.test(checkOut)) return json({ ok: false, error: "Use dates like 2027-06-13." }, 400);
    return json({ ok: true, kind, partner: "kayak", url: carUrl(destination, checkIn, checkOut) });
  }
  if (kind === "tours") {
    const destination = text(input.destination);
    if (!destination) return json({ ok: false, error: "Enter a destination." }, 400);
    return json({ ok: true, kind, partner: "stay22", url: getYourGuideSearchUrl(destination), via: "getyourguide" });
  }
  return json({ ok: false, error: "Choose flights, hotels, cars or tours." }, 400);
}

export async function GET(request: Request) { return answer(request); }
export async function POST(request: Request) { return answer(request); }
export async function OPTIONS() { return json({ ok: true }); }
