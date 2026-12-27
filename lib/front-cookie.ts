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
  let out = name + "=" + encodeURIComponent(value);
  if (options.maxAge !== undefined) out += "; Max-Age=" + Math.floor(options.maxAge);
  if (options.domain) out += "; Domain=" + options.domain;
  if (options.path) out += "; Path=" + options.path;
  if (options.httpOnly) out += "; HttpOnly";
  if (options.secure) out += "; Secure";
  if (options.sameSite) {
    const same = options.sameSite === true ? "strict" : options.sameSite;
    out += "; SameSite=" + same.charAt(0).toUpperCase() + same.slice(1);
  }
  return out;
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
