import { PUBLIC_LANG_COPY } from "@/lib/public-lang-copy";
/**
 * How the traveler gets to a stop, from the same words the website uses.
 * Car means a driving estimate. Transfer and flight are reserved for legs that
 * name them; the stop text itself uses ferry, train, walk, or car.
 */
export type TravelMethod = "walk" | "ferry" | "train" | "car" | "transfer" | "flight" | "unknown";

export function travelMethodOf(stop: { name?: string; notes?: string; address?: string }): TravelMethod {
  const text = `${stop.name ?? ""} ${stop.notes ?? ""} ${stop.address ?? ""}`;
  if (/ferry|boat|water taxi/i.test(text)) return "ferry";
  if (/train|funicular/i.test(text)) return "train";
  if (/walk|on foot/i.test(text)) return "walk";
  if (/transfer/i.test(text)) return "transfer";
  return "car";
}

export function travelMethodPhrase(method: TravelMethod): string {
  if (method === "ferry") return "by ferry";
  if (method === "train") return "by train";
  if (method === "walk") return "walking";
  if (method === "transfer") return "by transfer";
  if (method === "flight") return "by flight";
  if (method === "unknown") return "travel";
  return "driving estimate";
}

export type TravelLang = "en" | "es" | "he";

const LEG_LABEL: Record<TravelLang, Record<TravelMethod, string>> = {
  en: { walk: "On foot", ferry: "Ferry", train: "Train", car: "Drive", transfer: "Transfer", flight: "Flight", unknown: "Travel" },
  es: { walk: "A pie", ferry: "Ferry", train: "Tren", car: "En coche", transfer: "Traslado", flight: "Vuelo", unknown: "Viaje" },
  he: { walk: "ברגל", ferry: "מעבורת", train: "רכבת", car: "נסיעה", transfer: "הסעה", flight: "טיסה", unknown: "נסיעה" },
};

/** Label for the leg into a stop. Matches item.travelMethod, and the words in the leg text. */
export function travelLegLabel(method: TravelMethod | undefined, text: string | undefined, lang: TravelLang = "en"): string {
  const inferred = method && method !== "unknown" ? method : methodFromText(text);
  return LEG_LABEL[lang][inferred];
}

export function methodFromText(text: string | undefined): TravelMethod {
  const value = text ?? "";
  if (/ferry|boat|water taxi|מעבורת/i.test(value)) return "ferry";
  if (/train|funicular|רכבת/i.test(value)) return "train";
  if (/walk|on foot|walking|a pie|ברגל/i.test(value)) return "walk";
  if (/transfer|traslado/i.test(value)) return "transfer";
  if (/flight|טיסה|vuelo/i.test(value)) return "flight";
  if (/driv|car|coche/i.test(value)) return "car";
  return "unknown";
}

const PHRASE: Record<TravelLang, Record<string, string>> = {
  en: {},
  es: {
    "by ferry": "en ferri",
    "by train": "en tren",
    walking: "a pie",
    "by transfer": "en traslado",
    "by flight": "en vuelo",
    "driving estimate": "en coche (estimado)",
    travel: "de viaje",
    "from the last stop": "desde la última parada",
  },
  he: {
    "by ferry": "במעבורת",
    "by train": "ברכבת",
    walking: "ברגל",
    "by transfer": "בהסעה",
    "by flight": "בטיסה",
    "driving estimate": "בנסיעה (הערכה)",
    travel: "בדרך",
    "from the last stop": "מהעצירה הקודמת",
  },
};

/** Translate the method words in a leg line such as "≈43 min by ferry from ...". */
export function localizeTravelLeg(text: string | undefined, lang: TravelLang): string {
  if (!text) return "";
  let out = text;
  const approx = /^≈\s*/.exec(out);
  if (approx) {
    const rest = out.slice(approx[0].length);
    if (lang === "he") out = "כ־" + rest;
    else if (lang === "es") out = "unos " + rest;
    else out = "about " + rest;
  }
  if (lang === "en") return out;
  const phrases = PHRASE[lang];
  for (const [en, translated] of Object.entries(phrases)) out = out.split(en).join(translated);
  if (lang === "he") out = out.replace(/\bmin\b/g, "דק׳");
  const from = /^(.+?) from (.+)$/.exec(out);
  if (from) {
    const place = PUBLIC_LANG_COPY[lang][from[2]] ?? from[2];
    if (lang === "es") out = `${from[1]} desde ${place.replace(/^Un /, "un ").replace(/^Una /, "una ")}`;
    if (lang === "he") out = `${from[1]} מ${place}`;
  } else {
    const desde = /^(.+?) desde (.+)$/.exec(out);
    if (desde && lang === "es") out = `${desde[1]} desde ${PUBLIC_LANG_COPY.es[desde[2]] ?? desde[2]}`;
  }
  return out;
}
