/** Client-safe: does this look like a personal code (XXXX-XXXX-XX, Crockford base32) rather than a trip link? */
export function looksLikePersonalCodeInput(input: string): boolean {
  const t = input.trim();
  if (!/^[0-9A-Za-z]{4}[\s-]?[0-9A-Za-z]{4}[\s-]?[0-9A-Za-z]{2}$/.test(t)) return false;
  const v = t.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return /^[0-9A-HJKMNP-TV-Z]{10}$/.test(v) && (/[\s-]/.test(t) || t === t.toUpperCase());
}
