/** Set-Cookie the way NextResponse.cookies.set writes it, without next/server. */
export type CookieOptions = {
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: "lax" | "strict" | "none" | boolean;
  path?: string;
  maxAge?: number;
  domain?: string;
};

export function serializeCookie(name: string, value: string, options: CookieOptions = {}): string {
  // Match NextResponse.cookies.set: Path, Expires derived from maxAge, Max-Age,
  // then Secure, HttpOnly, SameSite in the same case Next writes.
  const attrs: string[] = [];
  const path = options.path ?? "/";
  if (path) attrs.push("Path=" + path);
  if (options.maxAge) {
    attrs.push("Expires=" + new Date(Date.now() + options.maxAge * 1000).toUTCString());
  }
  if (typeof options.maxAge === "number") attrs.push("Max-Age=" + options.maxAge);
  if (options.domain) attrs.push("Domain=" + options.domain);
  if (options.secure) attrs.push("Secure");
  if (options.httpOnly) attrs.push("HttpOnly");
  if (options.sameSite) {
    const same = options.sameSite === true ? "strict" : options.sameSite;
    attrs.push("SameSite=" + same);
  }
  const out = name + "=" + encodeURIComponent(value);
  return attrs.length ? out + "; " + attrs.join("; ") : out;
}

type CookieResponse = Response & { cookies: {
  set(name: string, value: string, options?: CookieOptions): void;
  get(name: string): { name: string; value: string; httpOnly?: boolean; path?: string; sameSite?: string; maxAge?: number } | undefined;
  getAll(): { name: string; value: string }[];
} };

export function withCookies(response: Response): CookieResponse {
  const wrapped = response as CookieResponse;
  wrapped.cookies = {
    set(name, value, options) {
      wrapped.headers.append("set-cookie", serializeCookie(name, value, options));
    },
    getAll() {
      const lines = typeof wrapped.headers.getSetCookie === "function" ? wrapped.headers.getSetCookie() : [];
      return lines.map((line) => {
        const pair = line.split(";")[0].trim();
        const eq = pair.indexOf("=");
        let value = pair.slice(eq + 1);
        try { value = decodeURIComponent(value); } catch { /* kept */ }
        return { name: pair.slice(0, eq), value };
      });
    },
    get(name) {
      const lines = typeof wrapped.headers.getSetCookie === "function" ? wrapped.headers.getSetCookie() : [];
      for (const line of lines) {
        const [pair, ...attrs] = line.split(";").map((part) => part.trim());
        const eq = pair.indexOf("=");
        if (eq < 0 || pair.slice(0, eq) !== name) continue;
        let value = pair.slice(eq + 1);
        try { value = decodeURIComponent(value); } catch { /* kept */ }
        const found: { name: string; value: string; httpOnly?: boolean; path?: string; sameSite?: string; maxAge?: number } = { name, value };
        for (const attr of attrs) {
          const [k, v] = attr.split("=");
          const key = k.trim().toLowerCase();
          if (key === "httponly") found.httpOnly = true;
          if (key === "path") found.path = v;
          if (key === "samesite") found.sameSite = (v ?? "").toLowerCase();
          if (key === "max-age") found.maxAge = Number(v);
        }
        return found;
      }
      return undefined;
    },
  };
  return wrapped;
}
