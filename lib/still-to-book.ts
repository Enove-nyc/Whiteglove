import type { CompanionDay } from "@/data/companion-demo";

export type BookingGap =
  | { kind: "outboundFlight"; date?: string; stop?: string }
  | { kind: "returnFlight"; date?: string; stop?: string }
  | { kind: "hotel"; date: string; stop?: string };

const isFlight = (title: string, kind: string) =>
  kind === "travel" && /flight|fly|depart|arriv|airlines?|airport|\b[A-Z]{2}\s?\d{2,4}\b/i.test(title);

const isHotel = (title: string, kind: string) =>
  kind === "rest" || /hotel|check[- ]?in|resort|suite|inn|stay|airbnb|lodge/i.test(title);

/** N-15: flag a missing outbound flight, return flight, or hotel for each stop. */
export function findBookingGaps(days: CompanionDay[], destination?: string): BookingGap[] {
  const gaps: BookingGap[] = [];
  if (!days.length) return gaps;
  const allItems = days.flatMap((d) => d.items.map((item) => ({ day: d, item })));
  const flights = allItems.filter((x) => isFlight(x.item.title, x.item.kind));
  const firstDay = days[0];
  const lastDay = days[days.length - 1];
  if (flights.length === 0) {
    gaps.push({ kind: "outboundFlight", date: firstDay?.date, stop: firstDay?.short || destination });
    if (days.length > 1) gaps.push({ kind: "returnFlight", date: lastDay?.date, stop: lastDay?.short || destination });
  } else if (flights.length === 1 && days.length > 1) {
    gaps.push({ kind: "returnFlight", date: lastDay?.date, stop: lastDay?.short || destination });
  }
  if (days.length > 1) {
    const seenStops = new Map<string, { firstDate: string; hasHotel: boolean }>();
    for (let i = 0; i < days.length - 1; i++) {
      const d = days[i]!;
      const stop = (d.short?.trim() || destination || "stop").trim();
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
