/**
 * NOT RUN by the build any more (scripts/cloudflare-build.mjs). Signed-out pages
 * are now rendered by the deployed Worker and checked for freshness
 * (lib/fresh-html.ts); a build-time copy lacks the deployed settings and store.
 *
 * After the OpenNext build, save signed-out HTML for a few public pages so the
 * Worker can answer them from static assets without starting Next.
 * Only the default address and ?lang=es|he are saved. Other query strings stay on Next.
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const port = 8839;
const origin = `http://127.0.0.1:${port}`;
const pages = [
  "/follow-flight",
  "/follow-flight?lang=es",
  "/follow-flight?lang=he",
  "/show-card",
  "/show-card?lang=es",
  "/show-card?lang=he",
  "/itinerary",
  "/itinerary?lang=es",
  "/itinerary?lang=he",
  "/book",
  "/save-booking",
];

function keyOf(path) {
  return path.replace(/^\//, "").replace(/[/?=&]/g, "_") || "root";
}

const child = spawn("npx", ["opennextjs-cloudflare", "preview", "--", "--local", "--port", String(port), "--ip", "127.0.0.1"], {
  stdio: ["ignore", "pipe", "pipe"],
  detached: true,
});
let log = "";
child.stdout.on("data", (d) => { log += d; });
child.stderr.on("data", (d) => { log += d; });

async function waitReady() {
  const start = Date.now();
  while (Date.now() - start < 90000) {
    try {
      const res = await fetch(origin + "/api/health", { headers: { host: "www.whitegloveitineraries.com" } });
      if (res.status) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("local preview did not start\n" + log.slice(-1500));
}

const outDir = join(process.cwd(), ".open-next", "assets", "_wg-front-html");
mkdirSync(outDir, { recursive: true });
const manifest = {};
try {
  await waitReady();
  for (const path of pages) {
    const res = await fetch(origin + path, { headers: { host: "www.whitegloveitineraries.com", accept: "text/html", "x-middleware-subrequest": "1" }, redirect: "manual" });
    const body = Buffer.from(await res.arrayBuffer());
    const headers = {};
    for (const [name, value] of res.headers) {
      if (["date", "server", "cf-ray", "alt-svc", "report-to", "nel", "connection", "transfer-encoding", "content-encoding", "content-length"].includes(name)) continue;
      headers[name] = value;
    }
    const key = keyOf(path);
    writeFileSync(join(outDir, key + ".bin"), body);
    manifest[path] = { key, status: res.status, headers };
    console.log("[snapshot]", path, res.status, body.length);
  }
  writeFileSync(join(outDir, "manifest.json"), JSON.stringify(manifest));
} finally {
  try { process.kill(-child.pid, "SIGTERM"); } catch {}
}
