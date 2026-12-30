export type UiLang = "en" | "es" | "he";

export function detectClientLang(): UiLang {
  if (typeof window === "undefined") return "en";
  try {
    const q = new URLSearchParams(window.location.search).get("lang");
    if (q === "es" || q === "he" || q === "en") return q;
    const mainLang = document.querySelector<HTMLElement>("main[lang]")?.getAttribute("lang")?.slice(0, 2);
    if (mainLang === "es" || mainLang === "he") return mainLang;
    const htmlLang = (document.documentElement.lang || "").slice(0, 2);
    if (htmlLang === "es" || htmlLang === "he") return htmlLang;
    const m = /(?:^|;\s*)wg-lang=(es|he)(?:;|$)/.exec(document.cookie || "");
    if (m && (m[1] === "es" || m[1] === "he")) return m[1];
    const saved = window.localStorage.getItem("wg-lang");
    if (saved === "es" || saved === "he") return saved;
  } catch { /* ignore */ }
  return "en";
}

export const ERROR_PAGE_COPY: Record<UiLang, { eyebrow: string; title: string; body: string; retry: string; home: string }> = {
  en: {
    eyebrow: "Something went wrong",
    title: "This page did not load.",
    body: "That is at our end, not yours, and nothing you were doing has been lost — a saved trip is saved. Try it again; if it keeps happening, tell us and we will look at it.",
    retry: "Try this page again",
    home: "Back to the front page",
  },
  es: {
    eyebrow: "Algo salió mal",
    title: "Esta página no se cargó.",
    body: "El problema es nuestro, no tuyo, y nada de lo que hacías se ha perdido: un viaje guardado sigue guardado. Inténtalo de nuevo; si sigue ocurriendo, avísanos y lo revisaremos.",
    retry: "Intentar cargar de nuevo",
    home: "Volver a la página principal",
  },
  he: {
    eyebrow: "משהו השתבש",
    title: "הדף הזה לא נטען.",
    body: "התקלה אצלנו ולא אצלך, ושום דבר שעשית לא אבד — טיול שנשמר נשאר שמור. נסו שוב; אם זה חוזר, ספרו לנו ונבדוק.",
    retry: "נסו לטעון שוב",
    home: "חזרה לדף הבית",
  },
};

export function localizeDateAriaLabel(label: string | undefined, lang: UiLang): string | undefined {
  if (!label || lang === "en") return label;
  const key = label.trim().toLowerCase();
  const map: Record<string, { es: string; he: string }> = {
    "check in": { es: "Entrada", he: "צ׳ק-אין" },
    "check-in": { es: "Entrada", he: "צ׳ק-אין" },
    "check-in date": { es: "Fecha de entrada", he: "תאריך צ׳ק-אין" },
    "check out": { es: "Salida", he: "צ׳ק-אאוט" },
    "check-out": { es: "Salida", he: "צ׳ק-אאוט" },
    "check-out date": { es: "Fecha de salida", he: "תאריך צ׳ק-אאוט" },
  };
  return map[key]?.[lang] ?? label;
}

export function changesOnPrefix(lang: UiLang): string {
  return lang === "es" ? "Cambios en " : lang === "he" ? "שינויים ב-" : "Changes on ";
}

export function yourTripFallback(lang: UiLang): string {
  return lang === "es" ? "tu viaje" : lang === "he" ? "הטיול שלך" : "your trip";
}

export const ACCOUNT_SHELL_COPY: Record<UiLang, {
  welcome: (name: string) => string;
  signedInAs: (id: string, unverified: boolean) => string;
  travelerFallback: string;
  readSource: string;
  seeDetail: string;
  yourTrips: string;
  noTripsYet: string;
  openApp: string;
}> = {
  en: {
    welcome: (name) => "Welcome, " + name + ".",
    signedInAs: (id, unverified) => "Signed in as " + id + "." + (unverified ? " Still unverified — check your email for the link." : ""),
    travelerFallback: "Traveler",
    readSource: "Read it at the source",
    seeDetail: "See the detail",
    yourTrips: "Your trips",
    noTripsYet: "No trips yet.",
    openApp: "Open the app",
  },
  es: {
    welcome: (name) => "Bienvenido, " + name + ".",
    signedInAs: (id, unverified) => "Sesión iniciada como " + id + "." + (unverified ? " Aún sin verificar: revisa tu correo para el enlace." : ""),
    travelerFallback: "Viajero",
    readSource: "Leer en la fuente",
    seeDetail: "Ver el detalle",
    yourTrips: "Tus viajes",
    noTripsYet: "Todavía no hay viajes.",
    openApp: "Abrir la app",
  },
  he: {
    welcome: (name) => "שלום, " + name + ".",
    signedInAs: (id, unverified) => "מחובר בתור " + id + "." + (unverified ? " עדיין לא מאומת — בדקו את הקישור באימייל." : ""),
    travelerFallback: "מטייל",
    readSource: "לקריאה במקור",
    seeDetail: "לצפייה בפרטים",
    yourTrips: "הטיולים שלך",
    noTripsYet: "אין עדיין טיולים.",
    openApp: "לפתיחת האפליקציה",
  },
};

export const MEETING_POINT_COPY: Record<UiLang, {
  heading: string;
  directions: string;
  change: string;
  remove: string;
  placeholder: string;
  ariaLabel: string;
  pin: string;
}> = {
  en: {
    heading: "Meeting point",
    directions: "Directions",
    change: "Change",
    remove: "Remove",
    placeholder: "Hotel entrance, pickup, or a note",
    ariaLabel: "Meeting point for this day",
    pin: "Pin to this day",
  },
  es: {
    heading: "Punto de encuentro",
    directions: "Cómo llegar",
    change: "Cambiar",
    remove: "Eliminar",
    placeholder: "Entrada del hotel, recogida o una nota",
    ariaLabel: "Punto de encuentro para este día",
    pin: "Fijar en este día",
  },
  he: {
    heading: "נקודת מפגש",
    directions: "הוראות הגעה",
    change: "שינוי",
    remove: "הסרה",
    placeholder: "כניסת המלון, איסוף או הערה",
    ariaLabel: "נקודת מפגש ליום הזה",
    pin: "הצמדה ליום הזה",
  },
};

export const COMMENT_SELECTOR_COPY: Record<UiLang, {
  ariaLabel: string;
  aboutWholeTrip: string;
  flightPrefix: string;
  lodgingPrefix: string;
  activityPrefix: string;
  arrow: string;
}> = {
  en: {
    ariaLabel: "What this is about",
    aboutWholeTrip: "About the whole trip",
    flightPrefix: "Flight ",
    lodgingPrefix: "",
    activityPrefix: "",
    arrow: " → ",
  },
  es: {
    ariaLabel: "Sobre qué es",
    aboutWholeTrip: "Sobre todo el viaje",
    flightPrefix: "Vuelo ",
    lodgingPrefix: "Alojamiento: ",
    activityPrefix: "Actividad: ",
    arrow: " → ",
  },
  he: {
    ariaLabel: "על מה ההערה",
    aboutWholeTrip: "על כל הטיול",
    flightPrefix: "טיסה: ",
    lodgingPrefix: "לינה: ",
    activityPrefix: "פעילות: ",
    arrow: " ← ",
  },
};

export function localizeCommentFlightRoute(from: string, to: string, lang: UiLang): string {
  const c = COMMENT_SELECTOR_COPY[lang];
  let a = from || "";
  let b = to || "";
  if (lang === "es") {
    a = a.replace(/\bNew York\b/g, "Nueva York").replace(/\bMilan\b/g, "Milán");
    b = b.replace(/\bNew York\b/g, "Nueva York").replace(/\bMilan\b/g, "Milán");
  } else if (lang === "he") {
    a = a.replace(/\bNew York\b/g, "ניו יורק").replace(/\bMilan\b/g, "מילאנו");
    b = b.replace(/\bNew York\b/g, "ניו יורק").replace(/\bMilan\b/g, "מילאנו");
  }
  return c.flightPrefix + a + c.arrow + b;
}

export function localizeTripUpdateText(text: string, lang: UiLang): string {
  if (!text || lang === "en") return text;
  const trimmed = text.trim();

  // 1. Exact full-phrase matches FIRST so phrases like "Trip updated" never turn into Spanglish/Heblish
  const exact: Record<"es" | "he", Record<string, string>> = {
    es: {
      "flight": "Vuelo",
      "travel advisory": "Aviso de viaje",
      "notice": "Aviso",
      "trip updated": "Viaje actualizado",
      "trip added": "Viaje añadido",
      "trip removed": "Viaje eliminado",
      "itinerary updated": "Itinerario actualizado",
      "itinerary added": "Itinerario añadido",
      "schedule updated": "Horario actualizado",
      "schedule added": "Horario añadido",
      "flight updated": "Vuelo actualizado",
      "flight added": "Vuelo añadido",
      "flight removed": "Vuelo eliminado",
      "hotel updated": "Alojamiento actualizado",
      "lodging updated": "Alojamiento actualizado",
      "published by the us state department.": "Publicado por el Departamento de Estado de EE. UU.",
      "published by the us state department": "Publicado por el Departamento de Estado de EE. UU.",
      "read it at the source": "Leer en la fuente",
      "see the detail": "Ver el detalle",
      "view on trip": "Ver en el viaje",
    },
    he: {
      "flight": "טיסה",
      "travel advisory": "אזהרת מסע",
      "notice": "הודעה",
      "trip updated": "הטיול עודכן",
      "trip added": "הטיול נוסף",
      "trip removed": "הטיול הוסר",
      "itinerary updated": "המסלול עודכן",
      "itinerary added": "המסלול נוסף",
      "schedule updated": "לוח הזמנים עודכן",
      "schedule added": "לוח הזמנים נוסף",
      "flight updated": "הטיסה עודכנה",
      "flight added": "הטיסה נוספה",
      "flight removed": "הטיסה הוסרה",
      "hotel updated": "הלינה עודכנה",
      "lodging updated": "הלינה עודכנה",
      "published by the us state department.": "פורסם על ידי מחלקת המדינה של ארה״ב.",
      "published by the us state department": "פורסם על ידי מחלקת המדינה של ארה״ב.",
      "read it at the source": "לקריאה במקור",
      "see the detail": "לצפייה בפרטים",
      "view on trip": "לצפייה בטיול",
    },
  };
  const exactHit = exact[lang][trimmed.toLowerCase()];
  if (exactHit) return exactHit;

  let out = text;

  // 2. Structured change-summary patterns produced by data/trip-changes.ts:
  // "<name> pickup time <before> → <after>."
  out = out.replace(/([^.;]+?)\s+pickup time\s+([^.;]+?)\s*→\s*([^.;]+)/gi, (_m, name: string, before: string, after: string) => {
    const cleanName = name.trim();
    const b = before.trim();
    const a = after.trim();
    return lang === "es"
      ? `${cleanName}: hora de recogida ${b} → ${a}`
      : `${cleanName}: שעת איסוף ${b} → ${a}`;
  });

  // 3. Full-phrase replacements inside longer sentences BEFORE single-word verb replacements
  const phrasePairs: Record<"es" | "he", [RegExp, string][]> = {
    es: [
      [/\bTrip updated\b/gi, "Viaje actualizado"],
      [/\bItinerary updated\b/gi, "Itinerario actualizado"],
      [/\bSchedule updated\b/gi, "Horario actualizado"],
      [/\bFlight updated\b/gi, "Vuelo actualizado"],
      [/\bRead it at the source\b/gi, "Leer en la fuente"],
      [/\bSee the detail\b/gi, "Ver el detalle"],
      [/\bView on trip\b/gi, "Ver en el viaje"],
      [/\bOn time\b/gi, "A tiempo"],
      [/\bLevel (\d)/g, "Nivel $1"],
      [/\bDelayed\b/g, "Retrasado"],
      [/\bCancelled\b|\bCanceled\b/g, "Cancelado"],
      [/\bGate\b/g, "Puerta"],
    ],
    he: [
      [/\bTrip updated\b/gi, "הטיול עודכן"],
      [/\bItinerary updated\b/gi, "המסלול עודכן"],
      [/\bSchedule updated\b/gi, "לוח הזמנים עודכן"],
      [/\bFlight updated\b/gi, "הטיסה עודכנה"],
      [/\bRead it at the source\b/gi, "לקריאה במקור"],
      [/\bSee the detail\b/gi, "לצפייה בפרטים"],
      [/\bView on trip\b/gi, "לצפייה בטיול"],
      [/\bOn time\b/gi, "בזמן"],
      [/\bLevel (\d)/g, "רמה $1"],
      [/\bDelayed\b/g, "בעיכוב"],
      [/\bCancelled\b|\bCanceled\b/g, "בוטלה"],
      [/\bGate\b/g, "שער"],
    ],
  };
  for (const [re, rep] of phrasePairs[lang]) out = out.replace(re, rep);

  // 4. Trailing item-level verbs ("<item> removed." / "<item> added." / "<item> updated.")
  out = out.replace(/\b(removed|added|updated)(?=\s*[.;,]|$)/gi, (_m, verb: string) => {
    const v = verb.toLowerCase();
    if (lang === "es") return v === "removed" ? "eliminado" : v === "added" ? "añadido" : "actualizado";
    return v === "removed" ? "הוסר" : v === "added" ? "נוסף" : "עודכן";
  });

  return out;
}
