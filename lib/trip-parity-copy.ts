/** Phase 2 trip parity copy, EN/ES/HE. Hebrew lives here, not in a component. */
type Lang = "en" | "es" | "he";

const COPY = {
  en: {
    share: "Share trip link",
    shared: "Trip link shared.",
    copied: "Trip link copied.",
    failed: "Couldn't share the trip link.",
    importTitle: "Import booking",
    importPh: "Paste confirmation text or link",
    importParse: "Read booking",
    importSave: "Add",
    importFallback: "Saved from the text on this device.",
    importDone: "Added.",
    remove: "Remove empty day",
    removed: "Empty day removed",
    undo: "Undo",
    transfer: "{duration} transfer",
    tight: "Tight · {duration} transfer",
    searchPh: "Find anything in this trip",
    none: "Nothing matched in this trip.",
  },
  es: {
    share: "Compartir enlace del viaje",
    shared: "Enlace del viaje compartido.",
    copied: "Enlace del viaje copiado.",
    failed: "No se pudo compartir el enlace del viaje.",
    importTitle: "Importar reserva",
    importPh: "Pega el texto o enlace de confirmación",
    importParse: "Leer reserva",
    importSave: "Agregar",
    importFallback: "Guardado desde el texto en este dispositivo.",
    importDone: "Agregado.",
    remove: "Quitar día vacío",
    removed: "Día vacío quitado",
    undo: "Deshacer",
    transfer: "Conexión de {duration}",
    tight: "Ajustada · conexión de {duration}",
    searchPh: "Buscar en este viaje",
    none: "No hay coincidencias en este viaje.",
  },
  he: {
    share: "שיתוף קישור לטיול",
    shared: "קישור הטיול שותף.",
    copied: "קישור הטיול הועתק.",
    failed: "לא ניתן לשתף את קישור הטיול.",
    importTitle: "ייבוא הזמנה",
    importPh: "הדבקת טקסט או קישור של אישור",
    importParse: "קריאת הזמנה",
    importSave: "הוספה",
    importFallback: "נשמר מהטקסט במכשיר הזה.",
    importDone: "נוסף.",
    remove: "הסרת יום ריק",
    removed: "היום הריק הוסר",
    undo: "ביטול",
    transfer: "החלפה של {duration}",
    tight: "צפוף · החלפה של {duration}",
    searchPh: "חיפוש בטיול הזה",
    none: "לא נמצאו תוצאות בטיול הזה.",
  },
} as const;

export function parityCopy(lang: string) {
  return COPY[(lang === "es" || lang === "he" ? lang : "en") as Lang];
}

export function formatLayoverDuration(minutes: number, lang: string): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (lang === "he") {
    if (h === 0) return `${m} דק׳`;
    if (m === 0) return `${h} שע׳`;
    return `${h} שע׳ ${m} דק׳`;
  }
  if (lang === "es") {
    if (h === 0) return `${m} min`;
    if (m === 0) return `${h} h`;
    return `${h} h ${m} min`;
  }
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

