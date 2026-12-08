/**
 * OFFICIAL AIRLINE PAGES, for the check-in card (F-012), quick links (F-023)
 * and "who fixes this?" (F-014) on the native trip payload.
 *
 * A small static table on purpose: no API, no key, no cost. Every deep link
 * below answered 200 when checked from our server on 7 Dec 2026 (America/
 * New_York). Airlines whose sites refused an automated check (403 or no
 * answer) carry only their homepage, never a guessed deep link — a wrong
 * check-in URL is worse than none. Add a deep link only after opening it.
 *
 * `checkInOpensHoursBefore` is the airline's usual web check-in window. It is
 * a reminder time, not a promise; some routes differ. Left out where we are
 * not sure.
 */

export type AirlineLinks = {
  code: string;
  name: string;
  /** Lower-case names and short forms the planner may have typed. */
  aliases: string[];
  website: string;
  checkIn?: string;
  baggage?: string;
  manageBooking?: string;
  help?: string;
  checkInOpensHoursBefore?: number;
};

export const AIRLINE_LINKS: AirlineLinks[] = [
  { code: "DL", name: "Delta", aliases: ["delta", "delta air lines", "delta airlines"], website: "https://www.delta.com/",
    checkIn: "https://www.delta.com/us/en/check-in/overview", baggage: "https://www.delta.com/us/en/baggage/overview",
    help: "https://www.delta.com/us/en/need-help/overview", checkInOpensHoursBefore: 24 },
  { code: "WN", name: "Southwest", aliases: ["southwest", "southwest airlines"], website: "https://www.southwest.com/",
    checkIn: "https://www.southwest.com/air/check-in/", baggage: "https://support.southwest.com/helpcenter/pathway/baggage",
    help: "https://www.southwest.com/contact-us/", checkInOpensHoursBefore: 24 },
  { code: "BA", name: "British Airways", aliases: ["british airways", "ba"], website: "https://www.britishairways.com/",
    checkIn: "https://www.britishairways.com/travel/olcilandingpageauthreq/public/en_gb",
    baggage: "https://www.britishairways.com/en-gb/information/baggage-essentials",
    help: "https://www.britishairways.com/en-gb/information/help-and-contacts", checkInOpensHoursBefore: 24 },
  { code: "B6", name: "JetBlue", aliases: ["jetblue", "jet blue", "jetblue airways"], website: "https://www.jetblue.com/",
    manageBooking: "https://www.jetblue.com/manage-trips", help: "https://www.jetblue.com/help", checkInOpensHoursBefore: 24 },
  { code: "AS", name: "Alaska Airlines", aliases: ["alaska", "alaska airlines"], website: "https://www.alaskaair.com/",
    baggage: "https://www.alaskaair.com/content/travel-info/baggage/overview", checkInOpensHoursBefore: 24 },
  { code: "AC", name: "Air Canada", aliases: ["air canada"], website: "https://www.aircanada.com/",
    checkIn: "https://www.aircanada.com/us/en/aco/home/fly/check-in.html", checkInOpensHoursBefore: 24 },
  { code: "AA", name: "American Airlines", aliases: ["american", "american airlines"], website: "https://www.aa.com/", checkInOpensHoursBefore: 24 },
  { code: "UA", name: "United", aliases: ["united", "united airlines"], website: "https://www.united.com/", checkInOpensHoursBefore: 24 },
  { code: "LH", name: "Lufthansa", aliases: ["lufthansa"], website: "https://www.lufthansa.com/", checkInOpensHoursBefore: 23 },
  { code: "AF", name: "Air France", aliases: ["air france"], website: "https://www.airfrance.us/", checkInOpensHoursBefore: 30 },
  { code: "KL", name: "KLM", aliases: ["klm", "klm royal dutch airlines"], website: "https://www.klm.us/", checkInOpensHoursBefore: 30 },
  { code: "LY", name: "El Al", aliases: ["el al", "elal", "el al israel airlines"], website: "https://www.elal.com/" },
];

/**
 * Which airline a flight is on: the flight number's designator first ("DL 182",
 * "DL182"), then the airline name as typed. Null when we do not know — the
 * caller then sends nothing airline-specific.
 */
export function airlineFor(flight: { airline?: string; flightNo?: string }): AirlineLinks | null {
  const designator = /^\s*([A-Z0-9]{2})\s?-?\d{1,4}[A-Z]?\s*$/i.exec(flight.flightNo ?? "")?.[1]?.toUpperCase();
  if (designator) {
    const hit = AIRLINE_LINKS.find((a) => a.code === designator);
    if (hit) return hit;
  }
  const typed = (flight.airline ?? "").trim().toLowerCase();
  if (!typed) return null;
  return AIRLINE_LINKS.find((a) => a.code.toLowerCase() === typed || a.aliases.includes(typed)) ?? null;
}
