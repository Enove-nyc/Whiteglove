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
  applyPlainConfig(target);
}

/** Same rule as applyWgiConfig in lib/wgi-config.ts, kept here so the cron entry imports nothing extra. */
let plainConfigRaw: string | undefined;
let plainConfig: Record<string, string> | null = null;
let plainConfigReady = false;
function applyPlainConfig(target: Record<string, string | undefined>): void {
  const raw = target.WGI_CONFIG;
  if (!plainConfigReady || raw !== plainConfigRaw) {
    plainConfigRaw = raw;
    plainConfigReady = true;
    plainConfig = null;
    if (raw) {
      try {
        const value = JSON.parse(raw) as unknown;
        if (value && typeof value === "object" && !Array.isArray(value)) {
          const out: Record<string, string> = {};
          for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
            if (typeof item === "string") out[key] = item;
          }
          plainConfig = out;
        }
      } catch {
        plainConfig = null;
      }
    }
  }
  if (!plainConfig) return;
  for (const [key, value] of Object.entries(plainConfig)) {
    if (key !== "WGI_CONFIG" && target[key] === undefined) target[key] = value;
  }
}

type Guard = { request: Request; revoked: boolean; upgradeEmail: string | null };

async function answerHotRoute(request: Request, env: unknown, ctx: Ctx): Promise<Response | null> {
  copyEnvToProcess(env as Record<string, unknown>);
  (globalThis as { __wgiWorkerEnv?: unknown }).__wgiWorkerEnv = env;
  (globalThis as { __wgiRequestOrigin?: string }).__wgiRequestOrigin = new URL(request.url).origin;

  let path = "";
  try { path = new URL(request.url).pathname; } catch { return null; }
  if (!path.startsWith("/api/")) return null;

  if (request.method === "GET" && (path === "/api/account/google/start" || path === "/api/account/google/callback")) {
    const { serveLightGoogle } = await import("./lib/light-google");
    return serveLightGoogle(request);
  }

  if (request.method === "POST" && path === "/api/native/v1/identity/switch-trip") {
    const { POST } = await import("./app/api/native/v1/identity/switch-trip/route");
    return POST(request as never);
  }

  if (request.method === "POST" && path === "/api/native/v1/identity/google") {
    const { serveNativeGoogle } = await import("./lib/light-native-google");
    return serveNativeGoogle(request);
  }

  const [{ isLightApiRequest, serveLightApi }, { isLightTripRequest, serveLightTripApi }] = await Promise.all([
    import("./lib/light-api"),
    import("./lib/light-trip-api"),
  ]);
  const lightApi = isLightApiRequest(request);
  const lightTrip = isLightTripRequest(request);
  if (!lightApi && !lightTrip) return null;

  const { guardAccountCookie, responseSetsAccountCookie, upgradedAccountCookie } = await import("./lib/account-session-revocation");
  const guard: Guard = await guardAccountCookie(request);
  let response: Response | null = null;
  if (lightApi) {
    try {
      response = await serveLightApi(guard.request.clone());
    } catch {
      response = null;
    }
  }
  if (!response && lightTrip) {
    try {
      response = await serveLightTripApi(guard.request, (p) => ctx.waitUntil(p));
    } catch {
      response = null;
    }
  }
  if (!response) return null;
  if (guard.upgradeEmail && !responseSetsAccountCookie(response)) {
    const cookie = await upgradedAccountCookie(guard.upgradeEmail);
    if (cookie) {
      const out = new Response(response.body, response);
      out.headers.append("set-cookie", cookie);
      return out;
    }
  }
  return response;
}

export default {
  async fetch(request: Request, env: unknown, ctx: Ctx): Promise<Response> {
    // Light routes below can load next/cache before cloudflare-worker.ts.
    // Next caches a fake AsyncLocalStorage if it loads first, and later Next
    // requests fail in routingHandler. Install the real one first.
    try {
      copyEnvToProcess(env as Record<string, unknown>);
      // Thin light path for /api/pro/* (zero next/server import: avoids starting Next for 404 or Pro status)
      if (new URL(request.url).pathname.startsWith("/api/pro/")) {
        copyEnvToProcess(env as Record<string, unknown>);
        const { isProEmail, proFeatureConfig } = await import("./lib/pro");
        const auth = request.headers.get("authorization") ?? "";
        let email: string | null = null;
        if (auth.toLowerCase().startsWith("bearer ")) {
          const token = auth.slice(7).trim();
          if (token) {
            const { verifyAccessToken } = await import("./lib/traveler-identity");
            const verified = await verifyAccessToken(token);
            if (verified.ok && verified.value.accountEmail) email = verified.value.accountEmail.trim().toLowerCase();
          }
        } else {
          const cookie = request.headers.get("cookie") ?? "";
          if (/(?:^|;\s*)white_glove_account=/.test(cookie)) {
            const { accountCookieName, readSessionEmail } = await import("./lib/account-core");
            const cName = accountCookieName();
            for (const part of cookie.split(";")) {
              const eq = part.indexOf("=");
              if (eq > 0 && part.slice(0, eq).trim() === cName) {
                const raw = part.slice(eq + 1).trim();
                let decoded = raw;
                try { decoded = decodeURIComponent(raw); } catch { /* ignore */ }
                const parsed = readSessionEmail(decoded);
                if (parsed) email = parsed.trim().toLowerCase();
                break;
              }
            }
          }
        }
        if (!email || !isProEmail(email)) {
          return Response.json({ error: "Not found." }, { status: 404 });
        }
        if (request.method === "GET" && new URL(request.url).pathname === "/api/pro/status") {
          return Response.json({ pro: true, features: proFeatureConfig() });
        }
      }
      // Thin light path for native identity/password/invites aliases (lazy-imports only the target route handler, never full Next)
      if (request.method === "POST") {
        const p = new URL(request.url).pathname;
        if (
          p === "/api/native/v1/identity/forgot-password" ||
          p === "/api/native/v1/password/forgot" ||
          p === "/api/native/v1/identity/reset-password" ||
          p === "/api/native/v1/password/reset" ||
          p === "/api/native/v1/identity/accept-invitation" ||
          p === "/api/native/v1/invites/accept"
        ) {
          copyEnvToProcess(env as Record<string, unknown>);
          const reqWithNext = Object.assign(request, { nextUrl: new URL(request.url) });
          if (p === "/api/native/v1/identity/forgot-password" || p === "/api/native/v1/password/forgot") {
            const { POST } = await import("./app/api/native/v1/password/forgot/route");
            return await POST(reqWithNext as never);
          }
          if (p === "/api/native/v1/identity/reset-password" || p === "/api/native/v1/password/reset") {
            const { POST } = await import("./app/api/native/v1/password/reset/route");
            return await POST(reqWithNext as never);
          }
          const { POST } = await import("./app/api/native/v1/invites/accept/route");
          return await POST(reqWithNext as never);
        }
      }
      if (request.method === "GET" && new URL(request.url).pathname === "/api/cron/trip-mail") {
        copyEnvToProcess(env as Record<string, unknown>);
        const { bearerMatches } = await import("./lib/cron-auth");
        const secret = process.env.CRON_SECRET;
        if (!secret) return Response.json({ error: "Not configured." }, { status: 403 });
        if (!bearerMatches(request.headers.get("authorization"), secret)) {
          return Response.json({ error: "Not authorized." }, { status: 401 });
        }
        if (new URL(request.url).searchParams.get("dry") !== "1") {
          return Response.json({ error: "Use dry=1." }, { status: 400 });
        }
        const { runTripMailJobs } = await import("./lib/trip-mail-jobs");
        const result = await runTripMailJobs(new Date(), { dryRun: true });
        return Response.json(result, { headers: { "Cache-Control": "no-store" } });
      }
      const { refuseLightCron } = await import("./lib/light-cron-refusal");
      const refused = await refuseLightCron(request);
      if (refused) return refused;
    } catch {
      /* the site worker answers instead */
    }
    try {
      const path = new URL(request.url).pathname;
      if (path === "/api/native/v1/profile" || path === "/api/trip-group/airport-lead" || path === "/go") {
        const { serveLightUnauth } = await import("./lib/light-unauth");
        const early = serveLightUnauth(request);
        if (early) return early;
      }
    } catch {
      /* the site worker answers instead */
    }
    const previewGuard = await import("./lib/preview-store-guard");
    previewGuard.installPreviewStoreGuard();
    const als = (globalThis as unknown as { AsyncLocalStorage?: unknown });
    if (!als.AsyncLocalStorage) {
      const hooks = await import("node:async_hooks");
      als.AsyncLocalStorage ??= hooks.AsyncLocalStorage;
    }
    try {
      if (request.method === "GET" || request.method === "HEAD") {
        copyEnvToProcess(env as Record<string, unknown>);
        const cookie = request.headers.get("cookie") ?? "";
        const path = new URL(request.url).pathname;
        if (path === "/login" || path === "/login/" || !/(?:^|;\s*)white_glove_account=/.test(cookie)) {
          const { servePrerendered } = await import("./lib/prerendered-front");
          const envObj = env as { ASSETS?: { fetch(request: Request): Promise<Response> } };
          const page = await servePrerendered(request, envObj as never);
          if (page) return page;
        }
      }
    } catch {
      /* the later prerender path answers instead */
    }
    try {
      if (request.method === "POST" && new URL(request.url).pathname === "/api/route-times") {
        copyEnvToProcess(env as Record<string, unknown>);
        const { serveLightRouteTimes } = await import("./lib/light-route-times");
        const light = await serveLightRouteTimes(request);
        if (light) return light;
      }
    } catch {
      /* the app answers instead */
    }
    try {
      const path = new URL(request.url).pathname;
      if ((request.method === "GET" || request.method === "HEAD") && (path === "/private-booking/review" || path === "/private-booking/review/")) {
        copyEnvToProcess(env as Record<string, unknown>);
        const { serveLightBookingReview } = await import("./lib/light-booking-review");
        const envObj = env as { ASSETS?: { fetch(request: Request): Promise<Response> } };
        const page = await serveLightBookingReview(request, envObj.ASSETS);
        if (page) return page;
      }
    } catch {
      /* the app answers instead */
    }
    try {
      const hot = await answerHotRoute(request, env, ctx);
      if (hot) return hot;
    } catch {
      /* the site worker answers instead */
    }
    try {
      copyEnvToProcess(env as Record<string, unknown>);
      const { serveLightBookingGate } = await import("./lib/light-booking-gate");
      const gate = await serveLightBookingGate(request);
      if (gate) return gate;
    } catch {
      /* the site worker answers instead */
    }
    try {
      const url = new URL(request.url);
      if (request.method === "GET" && url.pathname === "/api/wallet/google") {
        copyEnvToProcess(env as Record<string, unknown>);
        const { serveLightWalletStatus } = await import("./lib/light-wallet-status");
        const status = serveLightWalletStatus(request);
        if (status) return status;
        const { serveLightWallet } = await import("./lib/light-wallet");
        return await serveLightWallet(request);
      }
      if (request.method === "GET" && url.pathname === "/private-booking/booking-terms") {
        copyEnvToProcess(env as Record<string, unknown>);
        const { serveLightBookingPages } = await import("./lib/light-booking-pages");
        const bookingPage = await serveLightBookingPages(request);
        if (bookingPage) return bookingPage;
      }
      if (request.method === "GET" && url.pathname === "/api/account/wallet") {
        const cookie = request.headers.get("cookie") ?? "";
        const share = url.searchParams.get("share") || request.headers.get("x-wallet-share") || "";
        if (!/(?:^|;\s*)white_glove_account=/.test(cookie) && !share && !request.headers.get("authorization")) {
          return Response.json({ error: "Please sign in first." }, { status: 401, headers: { "cache-control": "private, no-store" } });
        }
      }
      if (request.method === "GET" && (url.pathname === "/signup" || url.pathname === "/signup/")) {
        const next = new URL("/login", url.origin);
        url.searchParams.forEach((value, key) => next.searchParams.append(key, value));
        next.searchParams.set("signup", "1");
        return Response.redirect(next, 307);
      }
    } catch {
      /* the site worker answers instead */
    }
    try {
      const url = new URL(request.url);
      const tripApp = /^\/(?:t|i)\/[^/]+\/app\/?$/.test(url.pathname);
      if (request.method === "GET" && (tripApp || url.pathname === "/api/trip-app/bootstrap")) {
        copyEnvToProcess(env as Record<string, unknown>);
        const light = await import("./lib/trip-app-light");
        if (url.pathname === "/api/trip-app/bootstrap") {
          const boot = await light.serveTripAppBootstrap(request, (p) => ctx.waitUntil(p));
          if (boot) return boot;
        } else {
          const envObj = env as { ASSETS?: { fetch(request: Request): Promise<Response> } };
          const page = await light.serveLightTripApp(request, envObj.ASSETS, (p) => ctx.waitUntil(p));
          if (page) return page;
        }
      }
    } catch {
      /* the site worker answers instead */
    }
    try {
      const path = new URL(request.url).pathname;
      if (request.method === "GET" && path === "/save") {
        const { serveSavePage } = await import("./lib/light-save-page");
        const envObj = env as { ASSETS?: { fetch(request: Request): Promise<Response> } };
        const page = await serveSavePage(request, envObj.ASSETS);
        if (page) return page;
      }
    } catch {
      /* the site worker answers instead */
    }
    try {
      const path = new URL(request.url).pathname;
      if (request.method === "GET" && path === "/account") {
        const cookie = request.headers.get("cookie") ?? "";
        if (!/(?:^|;\s*)white_glove_account=/.test(cookie)) {
          const url = new URL(request.url);
          const next = url.pathname + url.search;
          return Response.redirect(new URL("/login?next=" + encodeURIComponent(next), url.origin), 307);
        }
      }
      if (request.method === "GET" && (path === "/account" || path === "/itinerary" || path === "/app")) {
        copyEnvToProcess(env as Record<string, unknown>);
        const { guardAccountCookie, responseSetsAccountCookie, upgradedAccountCookie } = await import("./lib/account-session-revocation");
        const guard = await guardAccountCookie(request);
        const { serveAccountHtml } = await import("./lib/account-html-cache");
        const envObj = env as { CF_VERSION_METADATA?: { id?: string }; ASSETS?: { fetch(request: Request): Promise<Response> } };
        const cached = await serveAccountHtml(
          guard.request,
          ctx,
          async () => {
            if (path === "/account") {
              const { servePrerenderedAccountShell } = await import("./lib/account-prerendered-shell");
              const shell = await servePrerenderedAccountShell(guard.request, envObj.ASSETS);
              if (shell) return shell;
            }
            const worker = await loadSiteWorker();
            return worker.fetch(guard.request, env, ctx);
          },
          envObj.CF_VERSION_METADATA?.id ?? "",
          envObj.ASSETS,
          path === "/itinerary",
        );
        if (!cached && path === "/account") {
          const { servePrerenderedAccountShell } = await import("./lib/account-prerendered-shell");
          const shell = await servePrerenderedAccountShell(guard.request, envObj.ASSETS);
          if (shell) return shell;
        }
        if (!cached && path === "/itinerary") {
          const { serveSignedInItineraryShell } = await import("./lib/signed-itinerary-shell");
          const shell = await serveSignedInItineraryShell(guard.request, envObj.ASSETS);
          if (shell) return shell;
        }
        if (cached) {
          if (guard.upgradeEmail && !responseSetsAccountCookie(cached)) {
            const cookie = await upgradedAccountCookie(guard.upgradeEmail);
            if (cookie) {
              const out = new Response(cached.body, cached);
              out.headers.append("set-cookie", cookie);
              return out;
            }
          }
          return cached;
        }
      }
    } catch {
      /* the site worker answers instead */
    }
    try {
      const path = new URL(request.url).pathname;
      if (request.method === "GET" && path.startsWith("/i/")) {
        // Signed-in share pages used to skip this light renderer and load Next,
        // which cost hundreds of ms. The light page is the public share view.
        copyEnvToProcess(env as Record<string, unknown>);
        const { serveLightShareMiss } = await import("./lib/light-share-html");
        const envObj = env as { ASSETS?: { fetch(request: Request): Promise<Response> } };
        const light = await serveLightShareMiss(request, envObj.ASSETS);
        if (light) return light;
      }
    } catch {
      /* the later share path answers instead */
    }
    try {
      const path = new URL(request.url).pathname;
      if (request.method === "GET" && (path === "/itinerary" || path.startsWith("/i/") || path === "/follow-flight" || path === "/show-card" || path === "/book" || path === "/save-booking")) {
        copyEnvToProcess(env as Record<string, unknown>);
        const { guardAccountCookie, responseSetsAccountCookie, upgradedAccountCookie } = await import("./lib/account-session-revocation");
        const guard = await guardAccountCookie(request);
        const { serveFreshHtml } = await import("./lib/fresh-html");
        const envObj = env as { CF_VERSION_METADATA?: { id?: string }; ASSETS?: { fetch(request: Request): Promise<Response> } };
        const fresh = await serveFreshHtml(
          guard.request,
          ctx,
          async () => {
            const worker = await loadSiteWorker();
            return worker.fetch(guard.request, env, ctx);
          },
          envObj.CF_VERSION_METADATA?.id ?? "",
          { assets: envObj.ASSETS, hitOnly: path.startsWith("/i/") },
        );
        if (!fresh && path.startsWith("/i/")) {
          const { serveLightShareMiss } = await import("./lib/light-share-html");
          const light = await serveLightShareMiss(guard.request, envObj.ASSETS);
          if (light) return light;
        }
        if (fresh) {
          if (guard.upgradeEmail && !responseSetsAccountCookie(fresh)) {
            const cookie = await upgradedAccountCookie(guard.upgradeEmail);
            if (cookie) {
              const out = new Response(fresh.body, fresh);
              out.headers.append("set-cookie", cookie);
              return out;
            }
          }
          return fresh;
        }
      }
    } catch {
      /* the site worker answers instead */
    }
    // Answer prerendered public pages, the signed-in suggestions check and
    // signed-in trips from this thin entry, before cloudflare-worker.ts and
    // Next load. A cold isolate otherwise pays that load (hundreds of ms).
    try {
      const url = new URL(request.url);
      const path = url.pathname;
      if (request.method === "GET" && (path === "/api/trip-group/suggestions" || path === "/api/account/trips")) {
        copyEnvToProcess(env as Record<string, unknown>);
        const { guardAccountCookie, responseSetsAccountCookie, upgradedAccountCookie } = await import("./lib/account-session-revocation");
        const guard = await guardAccountCookie(request);
        const { serveLightTripApi } = await import("./lib/light-trip-api");
        let light: Response | null = null;
        try {
          light = await serveLightTripApi(guard.request, (p) => ctx.waitUntil(p));
        } catch {
          if (path === "/api/account/trips") {
            return Response.json({ error: "Your trips could not be reached. Please try again." }, { status: 503, headers: { "cache-control": "private, no-store" } });
          }
        }
        if (light) {
          if (guard.upgradeEmail && !responseSetsAccountCookie(light)) {
            const cookie = await upgradedAccountCookie(guard.upgradeEmail);
            if (cookie) {
              const out = new Response(light.body, light);
              out.headers.append("set-cookie", cookie);
              return out;
            }
          }
          return light;
        }
      }
      if (request.method === "GET" || request.method === "HEAD") {
        const cookie = request.headers.get("cookie") ?? "";
        const reqUrl = new URL(request.url);
        const pathName = reqUrl.pathname;
        const hasAccountCookie = /(?:^|;\s*)white_glove_account=/.test(cookie);
        // Signed-in "/" redirects to /itinerary (or /advisor) without starting Next.js unless asking for booking search.
        if (request.method === "GET" && pathName === "/" && hasAccountCookie) {
          const sp = reqUrl.searchParams;
          const askingForSearch = Boolean(
            ["flights", "hotels", "cars", "activities"].includes(sp.get("type") ?? "") ||
            sp.get("from") || sp.get("to") || sp.get("depart") || sp.get("return") || sp.get("destination"),
          );
          if (!askingForSearch) {
            copyEnvToProcess(env as Record<string, unknown>);
            const { brandFromRequestHeaders } = await import("./lib/site-brand-core");
            if (brandFromRequestHeaders(request.headers) === "itineraries") {
              const { accountCookieName, readSessionEmail } = await import("./lib/account-core");
              const cName = accountCookieName();
              let rawVal: string | undefined;
              for (const part of cookie.split(";")) {
                const eq = part.indexOf("=");
                if (eq > 0 && part.slice(0, eq).trim() === cName) {
                  const v = part.slice(eq + 1).trim();
                  try { rawVal = decodeURIComponent(v); } catch { rawVal = v; }
                  break;
                }
              }
              const who = readSessionEmail(rawVal);
              if (who) {
                const [{ getPlan }, { mayServeCompanionClients }, { ADVISER_SCREENS_ARE_PUBLIC }] = await Promise.all([
                  import("./lib/account-plan-store"),
                  import("./lib/account-limits"),
                  import("./lib/public-access"),
                ]);
                const plan = await getPlan(who).catch(() => "free" as const);
                const dest = ADVISER_SCREENS_ARE_PUBLIC && mayServeCompanionClients(plan) ? "/advisor" : "/itinerary";
                const lang = sp.get("lang");
                const target = lang === "es" || lang === "he" ? dest + "?lang=" + lang : dest;
                return Response.redirect(new URL(target, reqUrl.origin), 307);
              }
            }
          }
        }
        if (pathName === "/login" || pathName === "/login/" || pathName === "/offline" || pathName === "/offline/" || !hasAccountCookie) {
          copyEnvToProcess(env as Record<string, unknown>);
          const { servePrerendered } = await import("./lib/prerendered-front");
          const envObj = env as { ASSETS?: { fetch(request: Request): Promise<Response> } };
          let preReq = request;
          if ((pathName === "/offline" || pathName === "/offline/") && hasAccountCookie) {
            const hdrs = new Headers(request.headers);
            hdrs.delete("cookie");
            preReq = new Request(request.url, { method: request.method, headers: hdrs });
          }
          const page = await servePrerendered(preReq, envObj as never);
          if (page) return page;
        }
      }
    } catch {
      /* the site worker answers instead */
    }
    const worker = await loadSiteWorker();
    return worker.fetch(request, env, ctx);
  },

  async scheduled(controller: { cron?: string }, env: unknown, ctx: Ctx): Promise<void> {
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
    if (controller?.cron === "17 13 * * *") {
      ctx.waitUntil(
        import("./lib/trip-mail-jobs").then(async ({ runTripMailJobs }) => {
          const result = await runTripMailJobs();
          console.log("[cron] trip-mail", JSON.stringify(result));
        }),
      );
    }
  },
};
