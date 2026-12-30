import { IMPORT_TYPES } from "@/data/smart-import-files";

export type ImportLang = "en" | "es" | "he";

export type ImportErrorCode =
  | "sameOrigin"
  | "loginRequired"
  | "rateLimited"
  | "emptyInput"
  | "unreadableFile"
  | "unsupportedType"
  | "tooLarge"
  | "noBookingFound";

const TYPE_LIST = Object.values(IMPORT_TYPES).join(", ");

export const IMPORT_ERROR_COPY: Record<ImportLang, Record<ImportErrorCode, string>> = {
  en: {
    sameOrigin: "That request did not come from this site.",
    loginRequired: "Please log in first.",
    rateLimited: "Too many imports for now — try again in a bit.",
    emptyInput: `Paste a confirmation, or attach one — ${TYPE_LIST}.`,
    unreadableFile: "That file could not be read. Attach a PDF, a photo or a screenshot.",
    unsupportedType: `That is not a kind of file this can read. Attach a ${TYPE_LIST}.`,
    tooLarge: "That file is too large — try a smaller one, or a screenshot of just the confirmation.",
    noBookingFound: "Could not read a booking out of that. Try pasting the confirmation text directly, or a clearer photo.",
  },
  es: {
    sameOrigin: "La solicitud no provino de este sitio.",
    loginRequired: "Inicia sesión primero.",
    rateLimited: "Demasiadas importaciones por ahora. Inténtalo de nuevo en un momento.",
    emptyInput: `Pega una confirmación o adjunta un archivo (${TYPE_LIST}).`,
    unreadableFile: "No se pudo leer el archivo. Adjunta un PDF, una foto o una captura.",
    unsupportedType: `Tipo de archivo no compatible. Adjunta un ${TYPE_LIST}.`,
    tooLarge: "El archivo es demasiado grande. Prueba con uno más pequeño o una captura de la confirmación.",
    noBookingFound: "No se encontró ninguna reserva. Pega el texto de la confirmación o sube una foto más clara.",
  },
  he: {
    sameOrigin: "הבקשה לא הגיעה מהאתר הזה.",
    loginRequired: "יש להתחבר קודם.",
    rateLimited: "יותר מדי ייבואים כרגע — נסו שוב בעוד רגע.",
    emptyInput: `הדביקו אישור הזמנה או צרפו קובץ (${TYPE_LIST}).`,
    unreadableFile: "לא ניתן לקרוא את הקובץ. צרפו PDF, תמונה או צילום מסך.",
    unsupportedType: `סוג הקובץ אינו נתמך. צרפו ${TYPE_LIST}.`,
    tooLarge: "הקובץ גדול מדי — נסו קובץ קטן יותר או צילום מסך של האישור בלבד.",
    noBookingFound: "לא זוהתה הזמנה. נסו להדביק את טקסט האישור ישירות או להעלות תמונה ברורה יותר.",
  },
};

export function normalizeImportLang(value?: string | null): ImportLang {
  const v = (value ?? "").trim().toLowerCase();
  if (v === "es" || v.startsWith("es-")) return "es";
  if (v === "he" || v === "iw" || v.startsWith("he-") || v.startsWith("iw-")) return "he";
  return "en";
}

export function importErrorFor(code: ImportErrorCode, lang: ImportLang = "en"): string {
  return IMPORT_ERROR_COPY[lang][code];
}

export function resolveImportLang(input: {
  bodyLang?: string | null;
  cookieLang?: string | null;
  acceptLanguage?: string | null;
}): ImportLang {
  if (input.bodyLang) return normalizeImportLang(input.bodyLang);
  if (input.cookieLang) return normalizeImportLang(input.cookieLang);
  const al = (input.acceptLanguage ?? "").toLowerCase();
  const first = al.split(",")[0]?.split(";")[0]?.trim();
  return normalizeImportLang(first);
}
