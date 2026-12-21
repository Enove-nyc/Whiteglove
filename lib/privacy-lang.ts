/** Language of the public /privacy and /delete-account pages: ?lang=es or ?lang=he, otherwise English. */
export type PrivacyLang = "en" | "es" | "he";

export function privacyLang(value: unknown): PrivacyLang {
  const v = Array.isArray(value) ? value[0] : value;
  return v === "es" || v === "he" ? v : "en";
}

export function privacyDir(lang: PrivacyLang): "rtl" | "ltr" {
  return lang === "he" ? "rtl" : "ltr";
}
