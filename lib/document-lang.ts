/**
 * <html lang> (and dir for Hebrew) for the Spanish and Hebrew /privacy and
 * /delete-account pages.
 *
 * The root layout (app/layout.tsx) writes <html lang="en"> for every page, and
 * it cannot read the query string without making every page render per
 * request. The Spanish and Hebrew pages set their language on their own
 * <main lang="es"|"he">, so the document's language follows that <main>:
 * the build does it for the prerendered copies (scripts/prerendered-assets.ts),
 * and the Worker does it for the pages Next still renders per request (a
 * signed-in visitor, ?app=1). Nothing else in the page changes.
 */

const MAIN_LANG = /<main\b[^>]*\slang="(es|he)"/;
const HTML_EN = /<html\b([^>]*?)\slang="en"/;

/** The language the page's own <main> declares, when it is Spanish or Hebrew. */
export function pageMainLang(html: string): "es" | "he" | null {
  const m = MAIN_LANG.exec(html);
  return m ? (m[1] as "es" | "he") : null;
}

/** The HTML with <html lang> set to the page's language (dir="rtl" for Hebrew). Unchanged when the page is English. */
export function withDocumentLang(html: string, forced?: "es" | "he" | null): string {
  const lang = forced ?? pageMainLang(html);
  if (!lang || !HTML_EN.test(html)) return html;
  return html.replace(HTML_EN, (_all, attrs: string) => `<html${attrs} lang="${lang}"${lang === "he" ? ' dir="rtl"' : ""}`);
}

/** Is this a /privacy or /delete-account request in Spanish or Hebrew? */
export function wantsDocumentLang(request: { method: string; url: string }): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  let url: URL;
  try { url = new URL(request.url); } catch { return false; }
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
  const shareOrPrint = /^\/i\/[^/]+(\/print)?$/.test(path) || path === "/itinerary" || path === "/itinerary/print";
  if (path !== "/privacy" && path !== "/delete-account" && path !== "/follow-flight" && path !== "/show-card" && !shareOrPrint) return false;
  const lang = url.searchParams.get("lang");
  return lang === "es" || lang === "he";
}

/** A Next answer for such a request, with the document language set. Anything else comes back as it was. */
export async function withDocumentLangResponse(request: Request, response: Response): Promise<Response> {
  if (!wantsDocumentLang(request) || response.status !== 200) return response;
  if (!(response.headers.get("content-type") ?? "").includes("text/html")) return response;
  const html = await response.text();
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  const asked = new URL(request.url).searchParams.get("lang");
  const forced = asked === "es" || asked === "he" ? asked : null;
  return new Response(request.method === "HEAD" ? null : withDocumentLang(html, forced), { status: response.status, statusText: response.statusText, headers });
}
