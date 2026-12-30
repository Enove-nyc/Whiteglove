/**
 * After `opennextjs-cloudflare build`: put the prerendered public pages into
 * the Worker's static assets (`npm run build:cloudflare`, scripts/cloudflare-build.mjs).
 *
 * TWO KINDS OF COPY (free plan: 10 ms of CPU a request; see lib/prerendered-front.ts).
 *
 * 1. Files Cloudflare answers with no Worker at all. Only files whose answer is
 *    the same for every request to that path, whoever asks and from wherever:
 *      /manifest.webmanifest  the install manifest (lib/web-manifest.ts)
 *      /icon.png              the tab icon (app/icon.png, as Next built it)
 *    Their headers are in _headers below. The offline page stays with the
 *    Worker: its Content-Security-Policy line is longer than the 2,000
 *    characters a _headers line may have, and it is rarely asked for.
 *
 * 2. The prerendered twins of the public pages (lib/static-variants.ts), under
 *    PRERENDERED_ASSET_PREFIX: each page's HTML and its router segment
 *    prefetch files, exactly as Next built them, plus a manifest with each
 *    page's cache tags. The Worker serves these itself after the middleware's
 *    checks (lib/prerendered-front.ts), because who gets a twin depends on the
 *    host, the cookies and the address, which a static asset cannot see.
 *
 * Run with tsx from the repository root. Writes only into .open-next/assets.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { PRERENDERED_ASSET_PREFIX, PRERENDERED_MANIFEST_PATH, type PrerenderedManifest } from "../lib/prerendered-front";
import { webManifest } from "../lib/web-manifest";
import { siteResponseHeaders } from "../lib/response-headers";
import { STATIC_VARIANT_PREFIX } from "../lib/static-variants";
import { withDocumentLang } from "../lib/document-lang";

const HEADERS_MARKER = "# Added by scripts/prerendered-assets.ts.";

type Meta = { headers?: Record<string, string>; segmentPaths?: string[] };

export type PrerenderedAssetsResult = { manifest: PrerenderedManifest; staticFiles: string[] };

export function writePrerenderedAssets(root = process.cwd(), now = Date.now()): PrerenderedAssetsResult {
  const nextDir = join(root, ".next");
  const appDir = join(nextDir, "server", "app");
  const assets = join(root, ".open-next", "assets");
  if (!existsSync(assets)) throw new Error(".open-next/assets is missing: run opennextjs-cloudflare build first");
  const buildId = readFileSync(join(nextDir, "BUILD_ID"), "utf8").trim();
  const prerender = JSON.parse(readFileSync(join(nextDir, "prerender-manifest.json"), "utf8")) as { routes: Record<string, { initialRevalidateSeconds?: number | false }> };

  const copy = (from: string, to: string) => {
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(from, to);
  };

  // 2. The twins. A page built once for good (revalidate false), and a timed
  // page with the window Next would keep it for. Timed is what the production
  // build makes of /about, /privacy, /contact and /terms: with DATABASE_URL set
  // their published-pages read (lib/pages.ts) goes through cachedRead, which
  // caches for DB_CACHE_SECONDS. Previews build with no database, so there
  // they are built for good; skipping timed pages left those four out of
  // production only. The Worker serves a timed copy only inside its window
  // and only while none of its tags (which include the data's own tags, such
  // as "published-pages" and "db-content") was marked after the build.
  const manifest: PrerenderedManifest = { buildId, builtAt: now, pages: {} };
  for (const [route, info] of Object.entries(prerender.routes)) {
    if (route !== STATIC_VARIANT_PREFIX && !route.startsWith(`${STATIC_VARIANT_PREFIX}/`)) continue;
    const revalidate = info.initialRevalidateSeconds;
    if (revalidate !== false && !(typeof revalidate === "number" && Number.isFinite(revalidate) && revalidate > 0)) continue;
    const base = join(appDir, route);
    if (!existsSync(`${base}.html`) || !existsSync(`${base}.meta`)) continue;
    const meta = JSON.parse(readFileSync(`${base}.meta`, "utf8")) as Meta;
    const tags = (meta.headers?.["x-next-cache-tags"] ?? "").split(",").map((t) => t.trim()).filter(Boolean);
    const to = join(assets, PRERENDERED_ASSET_PREFIX, `${route}.html`);
    if (/^\/static-variant\/(privacy|delete-account)\/(es|he)$/.test(route) || /^\/static-variant\/account\/(es|he)$/.test(route) || /^\/static-variant\/trip-app\/(es|he)$/.test(route) || /^\/static-variant\/(privacy\/app)\/(es|he)$/.test(route)) {
      // Spanish and Hebrew copies carry their own <html lang> (lib/document-lang.ts).
      mkdirSync(dirname(to), { recursive: true });
      writeFileSync(to, withDocumentLang(readFileSync(`${base}.html`, "utf8")));
    } else {
      copy(`${base}.html`, to);
    }
    const segments: string[] = [];
    for (const segment of meta.segmentPaths ?? []) {
      const file = `${base}.segments${segment}.segment.rsc`;
      if (!existsSync(file)) continue;
      copy(file, join(assets, PRERENDERED_ASSET_PREFIX, `${route}.segments${segment}.segment.rsc`));
      segments.push(segment);
    }
    manifest.pages[route] = revalidate === false ? { tags, segments } : { tags, segments, revalidate };
  }
  // Booking review twins stay under /private-booking so Duffel is not on a
  // public static-variant page. Copy them to the asset names the light entry reads.
  for (const mode of ["live", "test", "blocked", "unavailable"]) {
    const route = `/private-booking/review-twin/${mode}`;
    const base = join(appDir, route);
    if (!existsSync(`${base}.html`)) continue;
    const destRoute = `/static-variant/private-booking-review/${mode}`;
    copy(`${base}.html`, join(assets, PRERENDERED_ASSET_PREFIX, `${destRoute}.html`));
    manifest.pages[destRoute] = { tags: [], segments: [] };
  }
  writeFileSync(join(assets, PRERENDERED_MANIFEST_PATH), JSON.stringify(manifest));

  // 1. Files with no Worker at all.
  const staticFiles: string[] = [];
  writeFileSync(join(assets, "manifest.webmanifest"), JSON.stringify(webManifest("itineraries")));
  staticFiles.push("/manifest.webmanifest");
  if (existsSync(join(appDir, "icon.png.body"))) {
    copy(join(appDir, "icon.png.body"), join(assets, "icon.png"));
    staticFiles.push("/icon.png");
  }

  // Headers for those files: the site headers they had from Next, less the
  // Content-Security-Policy, which governs pages, not a JSON file or an image
  // (and is too long for a _headers line). The twins' copies are reachable by
  // address too; they are never indexed.
  const site = siteResponseHeaders()
    .filter(({ key }) => key !== "Content-Security-Policy" && key !== "Reporting-Endpoints")
    .map(({ key, value }) => `  ${key}: ${value}`)
    .join("\n");
  // Run twice on one build, the block is replaced, not added again.
  const headersFile = join(assets, "_headers");
  const before = existsSync(headersFile) ? readFileSync(headersFile, "utf8") : "";
  const marker = before.indexOf(`\n${HEADERS_MARKER}`);
  if (marker >= 0) writeFileSync(headersFile, before.slice(0, marker));
  appendFileSync(
    headersFile,
    [
      "",
      HEADERS_MARKER,
      ...staticFiles.flatMap((path) => [path, site]),
      `${PRERENDERED_ASSET_PREFIX}/*`,
      "  X-Robots-Tag: noindex, nofollow",
      "",
    ].join("\n"),
  );
  return { manifest, staticFiles };
}

if (process.argv[1] && /prerendered-assets\.ts$/.test(process.argv[1])) {
  const { manifest, staticFiles } = writePrerenderedAssets();
  const pages = Object.entries(manifest.pages);
  console.log(`[prerendered-assets] ${pages.length} prerendered pages (${pages.reduce((n, [, p]) => n + p.segments.length, 0)} prefetch files) under ${PRERENDERED_ASSET_PREFIX}; static: ${staticFiles.join(", ")}`);
}
