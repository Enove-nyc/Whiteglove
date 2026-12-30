const MAX_URL = 2000;

/** http(s) only, length capped, never javascript: or data:. */
export function safeBookingUrl(raw: string | null | undefined): string | null {
  const value = (raw ?? "").trim();
  if (!value || value.length > MAX_URL) return null;
  if (/^(javascript|data):/i.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  return url.toString();
}
