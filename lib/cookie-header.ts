/**
 * Reads the Cookie request header the way Next does (the `cookie` package
 * Next bundles), for Worker code that answers before Next starts.
 *
 * Next decodes each cookie value once with decodeURIComponent and keeps the
 * raw value when decoding fails (a malformed percent sequence). Our account
 * cookie stores the email with encodeURIComponent, so the browser sends
 * "...%2540..." for "@"; Next hands routes "...%40...", and the session
 * parser decodes that to "@". A reader that skips the decode sees
 * "...%2540..." and rejects a valid session.
 *
 * Like Next: the first occurrence of a name wins, and a value wrapped in
 * double quotes loses them.
 */
export function decodeCookieValue(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function parseCookieHeader(header: string | null | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const name = part.slice(0, i).trim();
    if (!name || out.has(name)) continue;
    let value = part.slice(i + 1).trim();
    if (value.charCodeAt(0) === 0x22) value = value.slice(1, -1);
    out.set(name, decodeCookieValue(value));
  }
  return out;
}
