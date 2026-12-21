/**
 * The Worker's entry (wrangler.jsonc "main").
 *
 * WHY A THIN ENTRY (Workers Free: 10 ms of CPU). The scheduled cron runs in a
 * fresh isolate every 30 minutes. When cloudflare-worker.ts was the entry, that
 * isolate first evaluated every module the request path imports at the top
 * (about 36 modules, 286 KB of source: edge cache, prerendered pages, light API
 * routes, account session checks and their dependencies) before the light cron
 * ran. On production version 3b497a77 the 9:30 PM ET run took 51 ms of CPU with
 * nothing due.
 *
 * This file imports only the two small Durable Object classes. A scheduled run
 * loads lib/light-cron.ts (which imports nothing) and nothing else. The first
 * request in an isolate loads cloudflare-worker.ts on demand, so requests behave
 * exactly as before; only the cron stops paying for the request path.
 */
export { QuickAddLimits } from "./lib/quick-add-limits";
export { AccountPasswordDerivation } from "./lib/account-password-derivation";

type Ctx = { waitUntil(promise: Promise<unknown>): void };
type SiteWorker = {
  fetch(request: Request, env: unknown, ctx: Ctx): Promise<Response>;
};

let siteWorker: Promise<SiteWorker> | null = null;
function loadSiteWorker(): Promise<SiteWorker> {
  siteWorker ??= import("./cloudflare-worker").then((m) => m.default as SiteWorker);
  return siteWorker;
}

/** Same as copyEnvToProcess in cloudflare-worker.ts, for the cron. */
function copyEnvToProcess(env: Record<string, unknown>): void {
  const target = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  if (!target) return;
  for (const [key, value] of Object.entries(env)) {
    if (typeof value === "string" && target[key] === undefined) target[key] = value;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: Ctx): Promise<Response> {
    const worker = await loadSiteWorker();
    return worker.fetch(request, env, ctx);
  },

  async scheduled(_controller: unknown, env: unknown, ctx: Ctx): Promise<void> {
    // Runs in this invocation, without starting Next or loading the request path (lib/light-cron.ts).
    copyEnvToProcess(env as Record<string, unknown>);
    // Preview deployments share one store with the Tester. Their timer must not
    // send Time to leave mail. Manual GET cron still works for measurement.
    if (process.env.WGI_PREVIEW_SCHEDULED_CRON === "0") return;
    ctx.waitUntil(
      import("./lib/light-cron").then(async ({ runLightCron }) => {
        const result = await runLightCron();
        console.log("[cron] flight-status", JSON.stringify(result));
      }),
    );
  },
};
