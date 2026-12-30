/** Site language for dates: English, Spanish, or Hebrew. */
export type SiteDateLang = "en" | "es" | "he";

export function siteDateLang(raw?: string | null): SiteDateLang {
  const lang = (raw || "").toLowerCase();
  if (lang.startsWith("he")) return "he";
  if (lang.startsWith("es")) return "es";
  return "en";
}

export function siteDateLocale(lang: SiteDateLang): string {
  if (lang === "he") return "he";
  if (lang === "es") return "es";
  return "en-GB";
}

function utcDate(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
}

/** "Tue 11 Aug 2026" in the site language. */
export function formatSiteDate(iso: string, lang: SiteDateLang, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", year: "numeric" }): string {
  const at = utcDate(iso);
  if (!at) return "";
  return new Intl.DateTimeFormat(siteDateLocale(lang), { ...opts, timeZone: "UTC" }).format(at);
}

export function formatSiteMonthYear(year: number, monthIndex: number, lang: SiteDateLang): string {
  const at = new Date(Date.UTC(year, monthIndex, 1, 12));
  return new Intl.DateTimeFormat(siteDateLocale(lang), { month: "long", year: "numeric", timeZone: "UTC" }).format(at);
}

/** Sunday-first weekday initials in the site language. */
export function siteWeekdayInitials(lang: SiteDateLang): string[] {
  const fmt = new Intl.DateTimeFormat(siteDateLocale(lang), { weekday: "narrow", timeZone: "UTC" });
  // 2026-08-02 is a Sunday.
  return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(Date.UTC(2026, 7, 2 + i, 12))));
}

export function todayLabel(lang: SiteDateLang): string {
  if (lang === "he") return "היום";
  if (lang === "es") return "Hoy";
  return "Today";
}

export function chooseDateLabel(lang: SiteDateLang): string {
  if (lang === "he") return "בחרו תאריך";
  if (lang === "es") return "Elegir una fecha";
  return "Choose a date";
}

export const DATE_FIELD_COPY = {
  en: { pick: "choose a date", prev: "Previous month", next: "Next month", earliest: "Earliest", clear: "Clear" },
  es: { pick: "elija una fecha", prev: "Mes anterior", next: "Mes siguiente", earliest: "Primera", clear: "Borrar" },
  he: { pick: "בחרו תאריך", prev: "החודש הקודם", next: "החודש הבא", earliest: "הראשון", clear: "ניקוי" },
} as const;

export function forecastLabel(lang: SiteDateLang): string {
  if (lang === "he") return "תחזית ";
  if (lang === "es") return "Pronóstico ";
  return "Forecast ";
}

export function assistantPrefillQuestion(title: string | undefined, dateLabel: string, lang: SiteDateLang): string {
  const name = title || (lang === "he" ? "הטיול הזה" : lang === "es" ? "este viaje" : "this trip");
  if (!dateLabel) return name;
  if (lang === "he") return name + " ב־" + dateLabel;
  if (lang === "es") return name + " el " + dateLabel;
  return name + " on " + dateLabel;
}

export const PASSPORT_COPY = {
  en: { expired: "Expired", soon: "Under 6 months", valid: "Valid" },
  es: { expired: "Vencido", soon: "Menos de 6 meses", valid: "Válido" },
  he: { expired: "פג תוקף", soon: "פחות מ־6 חודשים", valid: "בתוקף" },
} as const;
