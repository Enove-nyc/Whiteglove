import type { CompanionDay, CompanionItem } from "@/data/companion-demo";
import { searchHref } from "@/lib/travel-tabs";

export type BookingGap =
  | { kind: "outboundFlight"; date?: string; stop?: string; from?: string; to?: string }
  | { kind: "returnFlight"; date?: string; stop?: string; from?: string; to?: string }
  | { kind: "hotel"; date: string; stop?: string; checkOut?: string };

const STRIP_LABEL = /^(Arrive|Home|Fly out|Open|Shabbos)$/i;
const STREET = /\b(via|viale|piazza|piazzale|lungo\w*|calle|carrer|street|st\.|avenue|ave\.|road|rd\.|rue|boulevard|blvd)\b/i;
const REGION = /\b(lake|lago|island|coast|valley|sea)\b/i;

function isFlightItem(item: CompanionItem): boolean {
  if (item.event?.kind === "flight") return true;
  if (item.travelMethod === "flight") return true;
  if (item.kind !== "travel") return false;
  const title = item.title || "";
  if (/→/.test(title) && /\([A-Z]{3}\)/.test(title)) return true;
  if (/^(Land at |Arrives )/i.test(title)) return true;
  return /flight|fly|depart|arriv|airlines?|airport|\b[A-Z]{2}\s?\d{2,4}\b/i.test(title);
}

function isStayItem(item: CompanionItem): boolean {
  if (item.event?.kind === "lodging") return true;
  if (/^Staying tonight:/i.test(item.title) || /^Check out\b/i.test(item.title)) return true;
  return item.kind === "rest" && /hotel|check[- ]?in|resort|suite|inn|stay|airbnb|lodge/i.test(item.title);
}

function addDays(iso: string, days: number): string {
  const ms = Date.parse(iso + "T00:00:00Z") + days * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

/** City for a night, never a street, a flight route, or a day-strip label. */
export function cityFromPlace(place: string | undefined): string | undefined {
  const raw = (place ?? "").trim();
  if (!raw || raw === "By air" || raw.includes("→")) return undefined;
  const parts = raw.split(",").map((part) => part.trim()).filter(Boolean);
  if (!parts.length) return undefined;
  if (parts.length === 1) return STREET.test(parts[0]) ? undefined : parts[0];
  const last = parts[parts.length - 1]!;
  if (REGION.test(last)) {
    const town = parts[parts.length - 2]!;
    return STREET.test(town) ? undefined : town;
  }
  if (STREET.test(parts[0]!)) return last;
  return parts[0];
}

function overnightCity(day: CompanionDay | undefined, days: CompanionDay[], destination?: string): string | undefined {
  const stay = day?.items.find((item) => isStayItem(item));
  const fromStay = cityFromPlace(stay?.place) || stay?.title.replace(/^Staying tonight:\s*/i, "").trim();
  if (fromStay && !STRIP_LABEL.test(fromStay)) return fromStay;
  const counts = new Map<string, number>();
  for (const d of days) {
    for (const item of d.items) {
      if (item.kind === "travel" || isFlightItem(item)) continue;
      const city = cityFromPlace(item.place);
      if (city) counts.set(city, (counts.get(city) ?? 0) + 1);
    }
  }
  let best: string | undefined;
  let n = 0;
  for (const [city, count] of counts) {
    if (count > n) {
      best = city;
      n = count;
    }
  }
  if (best) return best;
  const short = day?.short?.trim();
  if (short && !STRIP_LABEL.test(short)) return short;
  return destination;
}

function flightEnds(item: CompanionItem): { from?: string; to?: string } {
  const m = /^(.+?)\s*→\s*(.+)$/.exec(item.title || item.place || "");
  if (!m) return {};
  return { from: m[1]!.trim(), to: m[2]!.trim() };
}

function lodgingNights(days: CompanionDay[]): Set<string> {
  const covered = new Set<string>();
  for (const day of days) {
    if (!day.date) continue;
    for (const item of day.items) {
      if (!/^Staying tonight:/i.test(item.title) && item.event?.kind !== "lodging") continue;
      if (/^Check out\b/i.test(item.title)) continue;
      const nights = item.stayNights && item.stayNights > 0 ? item.stayNights : 1;
      for (let i = 0; i < nights; i++) covered.add(addDays(day.date, i));
    }
  }
  return covered;
}

function fliesOvernight(day: CompanionDay | undefined): boolean {
  return Boolean(day?.items.some((item) => isFlightItem(item) && /next day/i.test(item.arriveNote || "")));
}

/** Missing overnight lodging, keyed by city, and flights not yet on the trip. */
export function findBookingGaps(days: CompanionDay[], destination?: string): BookingGap[] {
  const gaps: BookingGap[] = [];
  if (!days.length) return gaps;
  const flights = days.flatMap((day) => day.items.filter(isFlightItem).map((item) => ({ day, item })));
  const departures = flights.filter((row) => row.item.event?.kind === "flight" || (/→/.test(row.item.title) && !/^Land at |^Arrives /i.test(row.item.title)));
  const firstDay = days[0];
  const lastDay = days[days.length - 1];
  const firstFlight = departures[0]?.item ?? flights[0]?.item;
  const lastFlight = departures[departures.length - 1]?.item ?? flights[flights.length - 1]?.item;
  if (departures.length === 0) {
    gaps.push({ kind: "outboundFlight", date: firstDay?.date, stop: overnightCity(firstDay, days, destination), ...flightEnds(firstFlight ?? { title: "", place: "", time: "", kind: "travel", note: "" }) });
    if (days.length > 1) gaps.push({ kind: "returnFlight", date: lastDay?.date, stop: overnightCity(lastDay, days, destination) });
  } else if (departures.length === 1 && days.length > 1) {
    const ends = flightEnds(departures[0]!.item);
    gaps.push({ kind: "returnFlight", date: lastDay?.date, stop: overnightCity(lastDay, days, destination), from: ends.to, to: ends.from });
  }

  if (days.length > 1) {
    const covered = lodgingNights(days);
    const missing = new Map<string, { first: string; last: string }>();
    for (let i = 0; i < days.length - 1; i++) {
      const day = days[i]!;
      const night = day.date;
      if (!night || covered.has(night) || fliesOvernight(day)) continue;
      const city = overnightCity(day, days, destination) || destination || "";
      const key = city || "stay";
      const existing = missing.get(key);
      if (!existing) missing.set(key, { first: night, last: night });
      else existing.last = night;
    }
    for (const [city, span] of missing) {
      gaps.push({
        kind: "hotel",
        date: span.first,
        checkOut: addDays(span.last, 1),
        stop: city === "stay" ? undefined : city,
      });
    }
  }
  void lastFlight;
  return gaps;
}

export function bookingGapLabel(gap: BookingGap, lang: "en" | "es" | "he" = "en"): string {
  const raw = gap.stop ? gap.stop : "";
  const where = raw.includes("→")
    ? (lang === "en" ? raw : raw.replace(/\bMilan\b/g, lang === "he" ? "מילאנו" : "Milán").replace(/\bNew York\b/g, lang === "he" ? "ניו יורק" : "Nueva York").replaceAll("→", lang === "he" ? "←" : "→"))
    : raw;
  if (gap.kind === "outboundFlight") {
    if (lang === "he") return where ? "טיסת הלוך · " + where : "טיסת הלוך";
    if (lang === "es") return where ? "Vuelo de ida · " + where : "Vuelo de ida";
    return where ? "Outbound flight · " + where : "Outbound flight";
  }
  if (gap.kind === "returnFlight") {
    if (lang === "he") return where ? "טיסת חזור · " + where : "טיסת חזור";
    if (lang === "es") return where ? "Vuelo de regreso · " + where : "Vuelo de regreso";
    return where ? "Return flight · " + where : "Return flight";
  }
  if (lang === "he") return where ? "מלון · " + where : "מלון";
  if (lang === "es") return where ? "Hotel · " + where : "Hotel";
  return where ? "Hotel · " + where : "Hotel";
}

/** Prefill the public hotel or flight search. Dates go in when the trip has them. */
export function bookingGapHref(gap: BookingGap): string {
  if (gap.kind === "hotel") {
    return searchHref("hotels", {
      destination: gap.stop,
      depart: gap.date,
      return: gap.checkOut,
    });
  }
  return searchHref("flights", {
    from: gap.from,
    to: gap.to || gap.stop,
    depart: gap.date,
  });
}
