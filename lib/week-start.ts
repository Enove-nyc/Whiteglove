/**
 * First day of the week for calendars and date pickers, by page language:
 * Sunday for English and Hebrew, Monday for Spanish.
 */
export type WeekLang = "en" | "es" | "he";

export function weekStartFor(lang: string | null | undefined): 0 | 1 {
  return (lang || "").toLowerCase().startsWith("es") ? 1 : 0;
}

/** Page language in the browser: <html lang>, which KeepPublicLang sets for ?lang=es/he. */
export function pageWeekLang(): string {
  if (typeof document === "undefined") return "en";
  return document.documentElement.lang || "en";
}

/** Rotate a Sunday-first list of seven labels so it starts on the week's first day. */
export function rotateWeek<T>(labels: readonly T[], start: 0 | 1): T[] {
  return [...labels.slice(start), ...labels.slice(0, start)];
}

/** Blank cells before day 1 of a month whose first day is `firstWeekday` (0 = Sunday). */
export function leadingBlanks(firstWeekday: number, start: 0 | 1): number {
  return (firstWeekday - start + 7) % 7;
}
