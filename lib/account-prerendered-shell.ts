/**
 * Signed-in /account from the Next-prerendered static twin.
 * The twin is built by Next itself (app/static-variant/account), so its
 * script list is the account page's own build output.
 */

import { parseAccountSession } from "./account-session";

type AssetsLike = { fetch(request: Request): Promise<Response> };

function cookieValue(header: string | null, name: string): string | undefined {
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

export async function servePrerenderedAccountShell(
  request: Request,
  assets: AssetsLike | undefined,
): Promise<Response | null> {
  if (!assets || request.method !== "GET") return null;
  const url = new URL(request.url);
  if (url.pathname !== "/account") return null;
  const langParam = url.searchParams.get("lang");
  if (url.search && !(url.searchParams.size === 1 && (langParam === "en" || langParam === "es" || langParam === "he"))) return null;
  if (request.headers.get("rsc") || request.headers.get("next-router-prefetch")) return null;
  const raw = cookieValue(request.headers.get("cookie"), "white_glove_account");
  let cookie = raw;
  if (cookie && cookie.includes("%")) {
    try { cookie = decodeURIComponent(cookie); } catch { /* keep */ }
  }
  const email = parseAccountSession(cookie) || (raw ? parseAccountSession(raw) : null);
  if (!email) return null;
  const lang = langParam === "es" || langParam === "he" ? langParam : "en";
  const asset = lang === "en"
    ? "/_wg-prerendered/static-variant/account"
    : "/_wg-prerendered/static-variant/account/" + lang;
  const res = await assets.fetch(new Request(new URL(asset, url.origin)));
  if (!res.ok) return null;
  const html = await res.text();
  if (!html.includes("wg-account")) return null;
  return new Response(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
      "x-wg-account-html": "shell",
    },
  });
}
