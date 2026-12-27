/**
 * NOT USED. Replaced by lib/fresh-html.ts: a build-time copy is rendered without
 * the deployed settings and store, so it dropped the Travel essentials block
 * on /itinerary and pointed og:image at localhost. Kept only for reference.
 *
 * Signed-out HTML saved at build time for public pages that otherwise render
 * through Next. Served from static assets. Any white_glove_* cookie or
 * Authorization header skips this, so signed-in HTML is never replaced.
 */
type AssetsLike = { fetch(request: Request): Promise<Response> };

const PATHS = new Set(["/follow-flight", "/show-card", "/itinerary", "/book"]);

function signedIn(request: Request): boolean {
  if (request.headers.get("authorization")) return true;
  return /(^|;\s*)white_glove_/.test(request.headers.get("cookie") ?? "");
}

function snapshotPath(url: URL): string | null {
  if (!PATHS.has(url.pathname)) return null;
  const keys = [...url.searchParams.keys()];
  if (keys.length === 0) return url.pathname;
  if (url.pathname === "/book") return null;
  if (keys.length === 1 && keys[0] === "lang") {
    const lang = url.searchParams.get("lang");
    if (lang === "es" || lang === "he") return url.pathname + "?lang=" + lang;
    if (lang === "en") return url.pathname;
  }
  return null;
}

export async function serveFrontHtml(request: Request, env: { ASSETS?: AssetsLike }): Promise<Response | null> {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  if (signedIn(request)) return null;
  if (!env.ASSETS) return null;
  const url = new URL(request.url);
  const key = snapshotPath(url);
  if (!key) return null;
  const manifestRes = await env.ASSETS.fetch(new Request(new URL("/_wg-front-html/manifest.json", url.origin)));
  if (!manifestRes.ok) return null;
  const manifest = await manifestRes.json() as Record<string, { key: string; status: number; headers: Record<string, string> }>;
  const entry = manifest[key];
  if (!entry) return null;
  const asset = await env.ASSETS.fetch(new Request(new URL("/_wg-front-html/" + entry.key + ".bin", url.origin)));
  if (!asset.ok) return null;
  const headers = new Headers(entry.headers);
  const body = request.method === "HEAD" ? null : await asset.arrayBuffer();
  return new Response(body, { status: entry.status, headers });
}
