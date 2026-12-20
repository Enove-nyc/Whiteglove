/**
 * Keeps ?lang=es or ?lang=he through the trip door's personal-code steps: the redirect from the trip
 * to "Who are you?", and the page opened after the code is accepted. English is the default and adds nothing.
 */
export type KeptLang = "es" | "he";

export function keptLang(lang: unknown): KeptLang | null {
  return lang === "es" || lang === "he" ? lang : null;
}

/** Adds the kept language to a same-site path, keeping any query or hash it already has. */
export function withKeptLang(path: string, lang: unknown): string {
  const keep = keptLang(lang);
  if (!keep || !path.startsWith("/") || path.startsWith("//")) return path;
  const hashAt = path.indexOf("#");
  const hash = hashAt >= 0 ? path.slice(hashAt) : "";
  const base = hashAt >= 0 ? path.slice(0, hashAt) : path;
  const q = base.indexOf("?");
  const params = new URLSearchParams(q >= 0 ? base.slice(q + 1) : "");
  if (params.has("lang")) return path;
  params.set("lang", keep);
  return (q >= 0 ? base.slice(0, q) : base) + "?" + params.toString() + hash;
}

/** The language asked for in the current browser address, if it is one we keep. */
export function langFromLocation(): KeptLang | null {
  if (typeof window === "undefined") return null;
  return keptLang(new URLSearchParams(window.location.search).get("lang"));
}
