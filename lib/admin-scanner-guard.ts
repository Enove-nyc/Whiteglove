/**
 * Reject common vulnerability-scanner paths on the admin hostname before Next
 * loads (MAN-9 item e).
 *
 * Automated scanners hit admin.whitegloveitineraries.com with bursts of
 * /.env, /env.json, /.git/config, *.js.map, /wp-login.php, etc. Letting those
 * through to Next costs 10-500 ms CPU per probe and triggers 503s on the Free
 * plan. Answering 404 here costs ~0 ms CPU and never affects any real admin
 * route or static JS/CSS chunk.
 */

const DEFAULT_ADMIN_HOSTS = new Set([
  "admin.whitegloveitineraries.com",
  "admin.whiteglovekoshertravel.com",
]);

const EXACT_SCANNER_PATHS = new Set([
  "/.env",
  "/.git",
  "/.git/config",
  "/.git/head",
  "/.ds_store",
  "/.htaccess",
  "/.htpasswd",
  "/env.json",
  "/env.js",
  "/env-config.js",
  "/config.json",
  "/config.js",
  "/runtime-config.js",
  "/appsettings.json",
  "/firebase-config.json",
  "/settings.json",
  "/package.json",
  "/composer.json",
  "/docker-compose.yml",
  "/openapi.json",
  "/swagger.json",
  "/mix-manifest.json",
  "/webpack-manifest.json",
  "/build-manifest.json",
  "/ngsw.json",
  "/xmlrpc.php",
  "/server-status",
  "/graphql",
]);

const SCANNER_PREFIXES = [
  "/.env.",
  "/.git/",
  "/.svn/",
  "/.hg/",
  "/wp-",
  "/wordpress",
  "/phpmyadmin",
  "/cgi-bin/",
  "/vendor/",
  "/actuator",
  "/site/.git",
];

function cleanHost(raw: string | null | undefined): string {
  return (raw ?? "").split(",")[0].trim().toLowerCase().replace(/:d+$/, "");
}

export function isAdminHost(host: string | null | undefined): boolean {
  const h = cleanHost(host);
  if (!h) return false;
  if (DEFAULT_ADMIN_HOSTS.has(h)) return true;
  const configured = cleanHost(process.env.ADMIN_HOST);
  return Boolean(configured && h === configured);
}

export function isScannerPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  if (EXACT_SCANNER_PATHS.has(lower)) return true;
  if (lower.endsWith(".map") || lower.endsWith(".php") || lower.endsWith(".env")) return true;
  return SCANNER_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

export function rejectAdminScanner(request: { url: string; headers: { get(name: string): string | null } }): Response | null {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return null;
  }
  if (!isAdminHost(request.headers.get("host") ?? url.host)) return null;
  if (!isScannerPath(url.pathname)) return null;
  return new Response("Not Found", {
    status: 404,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
