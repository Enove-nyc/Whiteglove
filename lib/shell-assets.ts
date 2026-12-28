/**
 * Build-time shell bytes and headers. Kept apart from lib/public-shell.ts so a
 * follow-flight or show-card miss does not evaluate Travel Essentials and the
 * affiliate modules that only the itinerary fill needs.
 */

type AssetsLike = { fetch(request: Request): Promise<Response> };

const SHELL_PATHS = new Set(["/itinerary", "/follow-flight", "/show-card", "/save-booking"]);

function keyOf(path: string): string {
  return path.replace(/^\//, "").replace(/[/?=&]/g, "_") || "root";
}

export async function readShell(assets: AssetsLike | undefined, origin: string, path: string, search: string): Promise<string | null> {
  if (!assets || !SHELL_PATHS.has(path)) return null;
  const key = path === "/save-booking" ? path : path + search;
  const res = await assets.fetch(new Request(new URL("/_wg-front-html/" + keyOf(key) + ".bin", origin)));
  if (!res.ok) return null;
  return await res.text();
}

let manifestCache: Record<string, { status: number; headers: Record<string, string> }> | null = null;

export async function readShellHeaders(assets: AssetsLike | undefined, origin: string, path: string, search: string): Promise<[string, string][] | null> {
  if (!assets) return null;
  if (!manifestCache) {
    const res = await assets.fetch(new Request(new URL("/_wg-front-html/manifest.json", origin)));
    if (!res.ok) return null;
    manifestCache = await res.json() as Record<string, { status: number; headers: Record<string, string> }>;
  }
  const row = manifestCache[path === "/save-booking" ? path : path + search];
  if (!row || row.status !== 200) return null;
  return Object.entries(row.headers);
}
