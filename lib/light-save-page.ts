const cssCache = new Map<string, string>();
import { safeBookingUrl } from "@/lib/save-booking-url";

type AssetsLike = { fetch(request: Request): Promise<Response> };

const COPY = {
  en: { title: "Save to trip", trip: "Trip", day: "Day", save: "Save", signin: "Sign in", sample: "Sample trips are read-only.", drag: "Drag this button to your bookmarks", bookmark: "Save to trip", bad: "This link cannot be saved.", saved: "Saved." },
  es: { title: "Guardar en el viaje", trip: "Viaje", day: "Día", save: "Guardar", signin: "Iniciar sesión", sample: "Los viajes de muestra son de solo lectura.", drag: "Arrastra este botón a tus marcadores", bookmark: "Guardar en el viaje", bad: "Este enlace no se puede guardar.", saved: "Guardado." },
  he: { title: "שמירה לטיול", trip: "טיול", day: "יום", save: "שמירה", signin: "התחברות", sample: "טיולי דוגמה הם לקריאה בלבד.", drag: "גררו את הכפתור לסימניות", bookmark: "שמירה לטיול", bad: "אי אפשר לשמור את הקישור הזה.", saved: "נשמר." },
} as const;

function langOf(url: URL): "en" | "es" | "he" {
  const lang = url.searchParams.get("lang");
  return lang === "es" || lang === "he" ? lang : "en";
}

function esc(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function bookmarkletHref(origin: string): string {
  return "javascript:(function(){window.open(" + JSON.stringify(origin + "/save") + "+'?url='+encodeURIComponent(location.href)+'&title='+encodeURIComponent(document.title)+'&text='+encodeURIComponent(String(getSelection())),'_blank');})();";
}

export async function serveSavePage(request: Request, assets?: AssetsLike): Promise<Response | null> {
  if (request.method !== "GET") return null;
  const url = new URL(request.url);
  if (url.pathname !== "/save") return null;
  const lang = langOf(url);
  const copy = COPY[lang];
  const dir = lang === "he" ? "rtl" : "ltr";
  const incoming = url.searchParams.get("url") || "";
  const safe = incoming ? safeBookingUrl(incoming) : "";
  const title = (url.searchParams.get("title") || "").slice(0, 160);
  const text = (url.searchParams.get("text") || "").slice(0, 500);
  let css = cssCache.get(lang) ?? "";
  if (!css && assets) {
    const shell = await assets.fetch(new Request(new URL("/_wg-front-html/itinerary.bin", url.origin)));
    if (shell.ok) {
      const html = await shell.text();
      css = [...html.matchAll(/<link[^>]+stylesheet[^>]*>/g)].map((m) => m[0]).join("");
      if (css) cssCache.set(lang, css);
    }
  }
  const bookmark = bookmarkletHref(url.origin);
  const data = JSON.stringify({ url: safe, title, text, lang, bad: Boolean(incoming) && !safe, copy }).replace(/</g, "\\u003c");
  const body = "<!DOCTYPE html><html lang=\"" + lang + "\" dir=\"" + dir + "\"><head><meta charset=\"utf-8\"/><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"/><meta name=\"robots\" content=\"noindex\"/><title>" + esc(copy.title) + " | White Glove Itineraries</title>" + css + "</head><body class=\"min-h-full bg-[var(--cream)]\"><main lang=\"" + lang + "\" dir=\"" + dir + "\" class=\"mx-auto max-w-xl px-5 py-10\"><h1 class=\"font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]\">" + esc(copy.title) + "</h1><p id=\"save-status\" class=\"mt-3 text-sm text-stone-600\"></p><div id=\"save-form\" hidden><label class=\"mt-4 block text-sm font-semibold\" for=\"save-trip\">" + esc(copy.trip) + "</label><select id=\"save-trip\" class=\"mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3\"></select><label class=\"mt-4 block text-sm font-semibold\" for=\"save-day\">" + esc(copy.day) + "</label><select id=\"save-day\" class=\"mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3\"></select><button id=\"save-go\" type=\"button\" class=\"mt-5 inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--navy)] px-4 text-sm font-semibold text-white\" aria-label=\"" + esc(copy.save) + "\"><svg viewBox=\"0 0 24 24\" class=\"h-5 w-5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" aria-hidden=\"true\"><path d=\"M5 12h14M13 6l6 6-6 6\"/></svg></button></div><p class=\"mt-8 text-sm text-stone-600\">" + esc(copy.drag) + "</p><p class=\"mt-2\"><a id=\"save-bookmarklet\" class=\"inline-flex min-h-11 items-center rounded-full border border-[var(--navy)] px-4 text-sm font-semibold text-[var(--navy)]\" href=\"" + esc(bookmark) + "\">" + esc(copy.bookmark) + "</a></p></main><script type=\"application/json\" id=\"save-data\">" + data + "</script><script src=\"/save-to-trip.js\" defer></script></body></html>";
  return new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store", "x-wg-fresh-html": "light" } });
}
