/**
 * Signed-in /itinerary from the build-time guest shell, without Next.
 *
 * The visible HTML differs from the guest shell in a few fixed places:
 * a Google Play badge preload, no extra script chunk, the Family trip chats
 * link, and the loading line. The flight payload also marks guest false.
 * Trip lists load on the client from /api/account/trips.
 */

import { parseAccountSession } from "./account-session";

type AssetsLike = { fetch(request: Request): Promise<Response> };

const BADGE = '<link rel="preload" as="image" href="/badges/google-play-en.svg"/>';
const VIEWPORT = '<meta name="viewport" content="width=device-width, initial-scale=1"/>';
const EXTRA_SCRIPT = '<script src="/_next/static/chunks/1jbtj828gtx_6.js" async=""></script>';

const CHATS: Record<string, string> = {
  en: "Family trip chats",
  es: "Chats del viaje en familia",
  he: "צ'אטים של הטיול המשפחתי",
};

function langOf(url: URL): "en" | "es" | "he" {
  const lang = url.searchParams.get("lang");
  return lang === "es" || lang === "he" ? lang : "en";
}

function keyOf(lang: string): string {
  return lang === "en" ? "itinerary" : "itinerary_lang_" + lang;
}

export function signedInItineraryHtml(shell: string, lang: "en" | "es" | "he"): string {
  let html = shell;
  if (!html.includes(BADGE)) html = html.replace(VIEWPORT, VIEWPORT + BADGE);
  html = html.replace(EXTRA_SCRIPT, "");
  const chats = CHATS[lang];
  if (!html.includes("/itinerary/inbox")) {
    html = html.replace("</p></div></section><section class=\"mx-auto max-w-7xl px-4 py-5", "</p><a class=\"mt-3 inline-flex min-h-11 items-center font-semibold underline\" href=\"/itinerary/inbox\">" + chats + "</a></div></section><section class=\"mx-auto max-w-7xl px-4 py-5");
  }
  html = html.replace('<p role="status" class="py-10 text-sm text-stone-600">Loading your trip…</p>', '<p class="py-10 text-sm text-stone-500">Loading your itineraries…</p>');
  // The guest flight payload stores the missing chats link as false. The HTML
  // above inserts that link, so the payload must carry the same link or React
  // hydrates without it and throws #418.
  const link = '["$","$L31",null,{"href":"/itinerary/inbox","className":"mt-3 inline-flex min-h-11 items-center font-semibold underline","children":"' + chats + '"}]';
  const escaped = link.replace(/"/g, "\\\"");
  html = html.replace('}],false]}]}', '}],' + escaped + '}]}]}');
  html = html.split('guest\\":true').join('guest\\":false');
  html = html.split('"guest":true').join('"guest":false');
  return html;
}

export async function serveSignedInItineraryShell(
  request: Request,
  assets: AssetsLike | undefined,
): Promise<Response | null> {
  if (!assets || request.method !== "GET") return null;
  const url = new URL(request.url);
  if (url.pathname !== "/itinerary") return null;
  const lang = langOf(url);
  if (url.search && url.search !== "?lang=" + lang) return null;
  const cookie = request.headers.get("cookie") ?? "";
  if (!/(?:^|;\s*)white_glove_account=/.test(cookie)) return null;
  const res = await assets.fetch(new Request(new URL("/_wg-front-html/" + keyOf(lang) + ".bin", url.origin)));
  if (!res.ok) return null;
  const shell = await res.text();
  const html = signedInItineraryHtml(shell, lang);
  return new Response(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
      "x-wg-account-html": "shell",
    },
  });
}
