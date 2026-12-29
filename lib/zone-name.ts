type CallLang = "en" | "es" | "he";
const localeOf = (lang: CallLang) => (lang === "en" ? "en-US" : lang);

/** A time zone shown in plain words, never as a raw IANA id ("America/New_York") or an offset ("GMT+00:00"), following the app's zoneName (2.0.5). */
const ZONE_TAG = (lang: CallLang) => (lang === "en" ? "en-US" : localeOf(lang));
const ZONE_KNOWN: Record<string, Record<CallLang, string>> = {
  "America/New_York": { en: "Eastern Time", es: "hora oriental", he: "שעון החוף המזרחי" },
  "America/Toronto": { en: "Eastern Time", es: "hora oriental", he: "שעון החוף המזרחי" },
  "America/Chicago": { en: "Central Time", es: "hora central", he: "שעון מרכז ארה״ב" },
  "America/Denver": { en: "Mountain Time", es: "hora de las Montañas", he: "שעון ההרים" },
  "America/Phoenix": { en: "Mountain Time", es: "hora de las Montañas", he: "שעון ההרים" },
  "America/Los_Angeles": { en: "Pacific Time", es: "hora del Pacífico", he: "שעון החוף המערבי" },
  "Europe/London": { en: "United Kingdom Time", es: "hora del Reino Unido", he: "שעון בריטניה" },
  "Europe/Rome": { en: "Central European Time", es: "hora de Europa central", he: "שעון מרכז אירופה" },
  "Europe/Paris": { en: "Central European Time", es: "hora de Europa central", he: "שעון מרכז אירופה" },
  "Europe/Madrid": { en: "Central European Time", es: "hora de Europa central", he: "שעון מרכז אירופה" },
  "Asia/Jerusalem": { en: "Israel Time", es: "hora de Israel", he: "שעון ישראל" },
};
const UTC_IDS = new Set(["UTC", "Etc/UTC", "Etc/GMT", "GMT", "Etc/UCT", "Etc/Universal", "Etc/Zulu", "Etc/GMT+0", "Etc/GMT-0", "Etc/GMT0", "Zulu", "UCT", "Universal"]);
const UTC_NAME: Record<CallLang, string> = { en: "UTC", es: "hora universal", he: "שעון אוניברסלי" };
const isOffsetOnly = (s: string) => /^(GMT|UTC)[+\-−]?\d*(:\d+)?$/.test(s.replace(/[\u200E\u200F\u061C\u2066-\u2069]/g, "").trim());

export function zoneName(zone: string, lang: CallLang): string {
  if (!zone) return "";
  if (UTC_IDS.has(zone)) return UTC_NAME[lang];
  for (const style of ["longGeneric", "long"] as const) {
    try {
      const part = new Intl.DateTimeFormat(ZONE_TAG(lang), { timeZone: zone, timeZoneName: style }).formatToParts(new Date()).find(p => p.type === "timeZoneName")?.value;
      if (part && !isOffsetOnly(part) && !part.includes("/")) return part;
    } catch { /* this runtime can't name it this way */ }
  }
  return ZONE_KNOWN[zone]?.[lang] ?? (zone.split("/").pop() ?? zone).replaceAll("_", " ");
}


