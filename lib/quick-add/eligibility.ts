/**
 * 2.1.0 quick add: who gets AI (Avraham's rule, docs/ai-add-item-plan-2.0.4.md §1.9). AI reading (server Gemini and
 * Gemini Nano on the phone) is offered only to travelers who say they are 18 or older AND whose known region signals
 * are all outside the EU/EEA, the UK and Switzerland (the Gemini API free tier can't serve those users). No usable
 * signal → no AI (fail closed). Everyone else types into the same box and gets the plain form, pre-filled by the
 * local reader, with OpenStreetMap place search. The server checks again on every call (its own IP country).
 */
export const BLOCKED_REGIONS: ReadonlySet<string> = new Set([
  // EU 27
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
  // EEA, UK, Switzerland
  "IS", "LI", "NO", "GB", "CH",
]);
const UNKNOWN = new Set(["", "XX", "T1", "ZZ", "EU"]);

export type RegionSignals = { deviceRegion: string | null; simCountry: string | null };
const norm = (v: string | null | undefined) => { const s = (v ?? "").trim().toUpperCase(); return /^[A-Z]{2}$/.test(s) && !UNKNOWN.has(s) ? s : null; };

/** True only when at least one signal is known and none is in a blocked region. */
export function regionAllowed(s: RegionSignals): boolean {
  const known = [norm(s.deviceRegion), norm(s.simCountry)].filter((v): v is string => !!v);
  return known.length > 0 && known.every((c) => !BLOCKED_REGIONS.has(c));
}

/** "en-US" / "es_419" / "he-IL-u-nu-latn" → "US" / null / "IL". */
export function regionFromLocale(tag: string | null | undefined): string | null {
  const parts = (tag ?? "").replace(/_/g, "-").split("-");
  for (const p of parts.slice(1)) { if (/^[A-Za-z]{2}$/.test(p)) return p.toUpperCase(); if (p.length === 1) break; }
  return null;
}

/** Age answer, stored on this phone with a version so the question can be asked again if it changes. */
export const AGE_KEY = "quickadd.age18.v1";
export type AgeAnswer = "yes" | "no" | null;
export const readAge = (raw: string | null | undefined): AgeAnswer => (raw === "yes" || raw === "no" ? raw : null);

export type AiGate = "ask" | "on" | "off" | "region";
/** What the sheet does with AI: ask the age question, use AI, AI off (said no), or not offered here (no message). */
export function aiGate(region: boolean, age: AgeAnswer): AiGate {
  if (!region) return "region";
  return age === "yes" ? "on" : age === "no" ? "off" : "ask";
}
