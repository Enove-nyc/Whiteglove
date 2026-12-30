export function cookieReader(header: string | null) {
  const jar = new Map<string, string>();
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const name = part.slice(0, i).trim();
    if (!name || jar.has(name)) continue;
    const raw = part.slice(i + 1).trim();
    let value = raw;
    try { value = decodeURIComponent(raw); } catch { /* kept as sent */ }
    jar.set(name, value);
  }
  return {
    get(name: string) { const value = jar.get(name); return value === undefined ? undefined : { name, value }; },
    has(name: string) { return jar.has(name); },
  };
}
