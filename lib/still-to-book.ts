import type { CompanionDay } from "@/data/companion-demo";

export type BookingGap =
  | { kind: "outboundFlight"; date?: string; stop?: string }
  | { kind: "returnFlight"; date?: string; stop?: string }
  | { kind: "hotel"; date: string; stop?: string };

const isFlight = (title: string, kind: string) =>
  kind === "travel" && /flight|fly|depart|arriv|airlines?|airport|\b[A-Z]{2}\s?\d{2,4}\b/i.test(title);

const isHotel = (title: string, kind: string) =>
  kind === "rest" || /hotel|check[- ]?in|resort|suite|inn|stay|airbnb|lodge/i.test(title);

const STRIP_LABEL = /^(Arrive|Home|Fly out|Open|Shabbos)$/i;

/** A place name for a booking gap. Day-strip labels such as "Fly out" are not places. */
function stopName(day: CompanionDay | undefined, destination?: string): string | undefined {
  const stay = day?.items.find((item) => item.kind !== "travel" && item.place)?.place?.split(",")[0]?.trim();
  if (stay) return stay;
  const place = day?.items.find((item) => item.place && item.place !== "By air")?.place?.split(",")[0]?.trim();
  if (place) return place;
  const short = day?.short?.trim();
  if (short && !STRIP_LABEL.test(short)) return short;
  return destination;
}

/** N-15: flag a missing outbound flight, return flight, or hotel for each stop. */
export function findBookingGaps(days: CompanionDay[], destination?: string): BookingGap[] {
  const gaps: BookingGap[] = [];
  if (!days.length) return gaps;
  const allItems = days.flatMap((d) => d.items.map((item) => ({ day: d, item })));
  const flights = allItems.filter((x) => isFlight(x.item.title, x.item.kind));
  const firstDay = days[0];
  const lastDay = days[days.length - 1];
  if (flights.length === 0) {
    gaps.push({ kind: "outboundFlight", date: firstDay?.date, stop: stopName(firstDay, destination) });
    if (days.length > 1) gaps.push({ kind: "returnFlight", date: lastDay?.date, stop: stopName(lastDay, destination) });
  } else if (flights.length === 1 && days.length > 1) {
    gaps.push({ kind: "returnFlight", date: lastDay?.date, stop: stopName(lastDay, destination) });
  }
  if (days.length > 1) {
    const seenStops = new Map<string, { firstDate: string; hasHotel: boolean }>();
    for (let i = 0; i < days.length - 1; i++) {
      const d = days[i]!;
      const stop = (stopName(d, destination) || "stop").trim();
      const dayHasHotel = d.items.some((it) => isHotel(it.title, it.kind));
      const existing = seenStops.get(stop);
      if (!existing) seenStops.set(stop, { firstDate: d.date ?? "", hasHotel: dayHasHotel });
      else if (dayHasHotel) existing.hasHotel = true;
    }
    for (const [stop, info] of seenStops.entries()) {
      if (!info.hasHotel && info.firstDate) gaps.push({ kind: "hotel", date: info.firstDate, stop: stop === "stop" ? undefined : stop });
    }
  }
  return gaps;
}

export function bookingGapLabel(gap: BookingGap): string {
  const where = gap.stop ? " in " + gap.stop : "";
  if (gap.kind === "outboundFlight") return "Outbound flight" + where;
  if (gap.kind === "returnFlight") return "Return flight" + where;
  return "Hotel" + where;
}
