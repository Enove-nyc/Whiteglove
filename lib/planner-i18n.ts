import { localizeFlightLabel } from "@/lib/schedule-times";

export type PlannerUiLang = "en" | "es" | "he";

export const PLANNER_ES: Record<string, string> = {
  "My trip · Editing": "Mi viaje · Editando",
  "· Editing": "· Editando",
  "Sign in to save this browser draft": "Inicia sesión para guardar este borrador del navegador",
  Preview: "Vista previa",
  "Trip budget": "Presupuesto del viaje",
  "Plan your trip": "Planifica tu viaje",
  "View trip setup": "Ver configuración del viaje",
  "Hide trip setup": "Ocultar configuración del viaje",
  "Start with your trip dates": "Empieza con las fechas de tu viaje",
  "Trip name": "Nombre del viaje",
  "First day": "Primer día",
  "Last day": "Último día",
  "Trip details": "Detalles del viaje",
  "Add bookings": "Añadir reservas",
  "Daily schedule": "Horario diario",
  "Travelers & sharing": "Viajeros y uso compartido",
  "Add flight": "Añadir vuelo",
  "Add hotel": "Añadir hotel",
  "Preview the whole itinerary": "Vista previa del itinerario completo",
  "Print / PDF": "Imprimir / PDF",
  "Share this itinerary": "Compartir este itinerario",
  Travelers: "Viajeros",
  "Add a traveler": "Añadir un viajero",
  Itinerary: "Itinerario",
  Templates: "Plantillas",
  "Find travel": "Buscar viajes",
  "Ask AI": "Preguntar a la IA",
  "Sign in": "Iniciar sesión",
  "Choose a date": "Elige una fecha",
  "Start date": "Fecha de inicio",
  "End date": "Fecha de fin",
  Save: "Guardar",
  Saved: "Guardado",
  Cancel: "Cancelar",
  Edit: "Editar",
  Remove: "Eliminar",
  Delete: "Eliminar",
  Notes: "Notas",
  Flights: "Vuelos",
  Lodging: "Alojamiento",
  Activities: "Actividades",
  "Packing checklist": "Lista de equipaje",
  "← Back to all itineraries": "← Volver a todos los itinerarios",
  Schedule: "Horario",
  Bookings: "Reservas",
  Documents: "Documentos",
  People: "Personas",
  More: "Más",
  "Review & publish": "Revisar y publicar",
  Tonight: "Esta noche",
  "On the flight": "En el vuelo",
  "no hotel needed tonight": "no hace falta hotel esta noche",
  "No hotel needed tonight": "No hace falta hotel esta noche",
  "+ Stop": "+ Parada",
  "Add stop": "Añadir parada",
  "Add activity": "Añadir actividad",
  "Add photo": "Añadir foto",
  "Meeting point": "Punto de encuentro",
  "Meeting point for this day": "Punto de encuentro para este día",
  "Hotel entrance, pickup, or a note": "Entrada del hotel, recogida o una nota",
  "Pin to this day": "Fijar en este día",
  Directions: "Cómo llegar",
  Change: "Cambiar",
  "1 stop": "1 escala",
  "Check-in time not provided": "Hora de check-in no indicada",
  "Open trip app": "Abrir app del viaje",
  "Copy link": "Copiar enlace",
  Copied: "Copiado",
  Share: "Compartir",
  Invite: "Invitar",
  "Share link": "Enlace para compartir",
  "Who is traveling": "Quién viaja",
  "No stops yet": "Todavía no hay paradas",
  "Nothing planned yet": "Nada planeado todavía",
  "Save changes": "Guardar cambios",
  "Saving…": "Guardando…",
  Done: "Listo",
  Close: "Cerrar",
  Back: "Volver",
  Next: "Siguiente",
  Today: "Hoy",
  "Day-by-day": "Día a día",
  "Overview": "Resumen",
  "Budget": "Presupuesto",
  "Checklist": "Lista",
};

export const PLANNER_HE: Record<string, string> = {
  "My trip · Editing": "הטיול שלי · עריכה",
  "· Editing": "· עריכה",
  "Sign in to save this browser draft": "התחברו כדי לשמור את הטיוטה בדפדפן",
  Preview: "תצוגה מקדימה",
  "Trip budget": "תקציב הטיול",
  "Plan your trip": "תכננו את הטיול",
  "View trip setup": "הצגת הגדרת הטיול",
  "Hide trip setup": "הסתרת הגדרת הטיול",
  "Start with your trip dates": "התחילו עם תאריכי הטיול",
  "Trip name": "שם הטיול",
  "First day": "היום הראשון",
  "Last day": "היום האחרון",
  "Trip details": "פרטי הטיול",
  "Add bookings": "הוספת הזמנות",
  "Daily schedule": "לוח זמנים יומי",
  "Travelers & sharing": "מטיילים ושיתוף",
  "Add flight": "הוספת טיסה",
  "Add hotel": "הוספת מלון",
  "Preview the whole itinerary": "תצוגה מקדימה של כל המסלול",
  "Print / PDF": "הדפסה / PDF",
  "Share this itinerary": "שיתוף המסלול",
  Travelers: "מטיילים",
  "Add a traveler": "הוספת מטייל",
  Itinerary: "מסלול",
  Templates: "תבניות",
  "Find travel": "חיפוש נסיעות",
  "Ask AI": "לשאול את הבינה המלאכותית",
  "Sign in": "התחברות",
  "Choose a date": "בחרו תאריך",
  "Start date": "תאריך התחלה",
  "End date": "תאריך סיום",
  Save: "שמירה",
  Saved: "נשמר",
  Cancel: "ביטול",
  Edit: "עריכה",
  Remove: "הסרה",
  Delete: "מחיקה",
  Notes: "הערות",
  Flights: "טיסות",
  Lodging: "לינה",
  Activities: "פעילויות",
  "Packing checklist": "רשימת אריזה",
  "← Back to all itineraries": "← חזרה לכל המסלולים",
  Schedule: "לוח זמנים",
  Bookings: "הזמנות",
  Documents: "מסמכים",
  People: "משתתפים",
  More: "עוד",
  "Review & publish": "בדיקה ופרסום",
  Tonight: "הלילה",
  "On the flight": "בטיסה",
  "no hotel needed tonight": "אין צורך במלון הלילה",
  "No hotel needed tonight": "אין צורך במלון הלילה",
  "+ Stop": "+ עצירה",
  "Add stop": "הוספת עצירה",
  "Add activity": "הוספת פעילות",
  "Add photo": "הוספת תמונה",
  "Meeting point": "נקודת מפגש",
  "Meeting point for this day": "נקודת מפגש ליום הזה",
  "Hotel entrance, pickup, or a note": "כניסת המלון, איסוף או הערה",
  "Pin to this day": "הצמדה ליום הזה",
  Directions: "הוראות הגעה",
  Change: "שינוי",
  "1 stop": "עצירה אחת",
  "Check-in time not provided": "שעת הצ׳ק-אין לא צוינה",
  "Open trip app": "לפתיחת אפליקציית הטיול",
  "Copy link": "העתקת קישור",
  Copied: "הועתק",
  Share: "שיתוף",
  Invite: "הזמנה",
  "Share link": "קישור שיתוף",
  "Who is traveling": "מי נוסע",
  "No stops yet": "אין עדיין עצירות",
  "Nothing planned yet": "אין עדיין תכנון",
  "Save changes": "שמירת שינויים",
  "Saving…": "שומר…",
  Done: "בוצע",
  Close: "סגירה",
  Back: "חזרה",
  Next: "הבא",
  Today: "היום",
  "Day-by-day": "יום אחר יום",
  "Overview": "סקירה",
  "Budget": "תקציב",
  "Checklist": "רשימה",
};

const EN_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const ES_MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const HE_MONTHS = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];

function formatMonthDayIntl(monthIdx: number, day: number, lang: "es" | "he"): string {
  const locale = lang === "es" ? "es-ES" : "he-IL";
  return new Intl.DateTimeFormat(locale, { month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(2026, monthIdx, day)));
}

/** Localize dynamic planner strings (month-day dates via Intl, free time, day numbers, flight summaries). */
export function localizePlannerPhrase(text: string, lang: PlannerUiLang): string {
  if (!text || lang === "en") return text;
  const dict = lang === "es" ? PLANNER_ES : PLANNER_HE;
  const trimmed = text.trim();
  if (dict[trimmed]) return text.replace(trimmed, dict[trimmed]);

  let out = text;

  if (trimmed.endsWith("· Editing")) {
    out = out.replace("· Editing", dict["· Editing"]);
  }

  // "Free time — about 3 h" / "Free time — about 2.5 h"
  out = out.replace(/Free time\s*—\s*about\s*([\d.]+)\s*h\b/gi, (_m, n: string) =>
    lang === "es" ? `Tiempo libre — aprox. ${n} h` : `זמן חופשי — כ-${n} שעות`
  );

  // "Day 1"
  out = out.replace(/^(\s*)Day\s+(\d+)(\s*)$/i, (_m, a: string, n: string, b: string) =>
    `${a}${lang === "es" ? "Día" : "יום"} ${n}${b}`
  );

  // "N stops"
  out = out.replace(/^(\s*)(\d+)\s+stops(\s*)$/i, (_m, a: string, n: string, b: string) =>
    `${a}${n} ${lang === "es" ? "escalas" : "עצירות"}${b}`
  );

  // Flight journey / arrival strings
  if (/\b(Depart|Arrive|Arrives|Next day|Eastern Time|Central European Time)\b/.test(out)) {
    out = localizeFlightLabel(out, lang);
  }

  // Fix any leftover English "June 13" or ES/HE month-before-day "junio 13" / "יוני 13" through Intl
  out = out.replace(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})\b/g, (_m, mon: string, day: string) => {
    const idx = EN_MONTHS.indexOf(mon);
    return idx >= 0 ? formatMonthDayIntl(idx, Number(day), lang) : _m;
  });
  if (lang === "es") {
    out = out.replace(/\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\s+(\d{1,2})\b/gi, (_m, mon: string, day: string) => {
      const idx = ES_MONTHS.indexOf(mon.toLowerCase());
      return idx >= 0 ? formatMonthDayIntl(idx, Number(day), "es") : _m;
    });
  } else if (lang === "he") {
    out = out.replace(/(ינואר|פברואר|מרץ|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר)\s+(\d{1,2})\b/g, (_m, mon: string, day: string) => {
      const idx = HE_MONTHS.indexOf(mon);
      return idx >= 0 ? formatMonthDayIntl(idx, Number(day), "he") : _m;
    });
  }

  return out;
}
