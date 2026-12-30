export type UiLang = "en" | "es" | "he";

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

export function localizeTripUpdateText(text: string, lang: UiLang): string {
  if (!text || lang === "en") return text;
  const pairs: Record<"es" | "he", [RegExp, string][]> = {
    es: [
      [/^Flight$/i, "Vuelo"],
      [/^Travel advisory$/i, "Aviso de viaje"],
      [/^Notice$/i, "Aviso"],
      [/\bDelayed\b/g, "Retrasado"],
      [/\bCancelled\b|\bCanceled\b/g, "Cancelado"],
      [/\bOn time\b/gi, "A tiempo"],
      [/\bGate\b/g, "Puerta"],
      [/\bLevel (\d)/g, "Nivel $1"],
      [/\bView on trip\b/gi, "Ver en el viaje"],
    ],
    he: [
      [/^Flight$/i, "טיסה"],
      [/^Travel advisory$/i, "אזהרת מסע"],
      [/^Notice$/i, "הודעה"],
      [/\bDelayed\b/g, "בעיכוב"],
      [/\bCancelled\b|\bCanceled\b/g, "בוטלה"],
      [/\bOn time\b/gi, "בזמן"],
      [/\bGate\b/g, "שער"],
      [/\bLevel (\d)/g, "רמה $1"],
      [/\bView on trip\b/gi, "לצפייה בטיול"],
    ],
  };
  let out = text;
  for (const [re, rep] of pairs[lang]) out = out.replace(re, rep);
  return out;
}
