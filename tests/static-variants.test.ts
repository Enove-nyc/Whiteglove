import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { isStaticVariantPath, staticVariantFor } from "@/lib/static-variants";

/**
 * The prerendered twins of the public pages (the 10 ms free-plan limit,
 * AGENTS.md). Each case is a way somebody could be handed a page that was not
 * built for them, or a way the twin could be reached by address.
 */
const req = (url: string, headers: Record<string, string> = {}, method = "GET") => ({
  method,
  url,
  headers: { get: (n: string) => (headers as Record<string, string>)[n.toLowerCase()] ?? null },
});
const HOST = "https://www.whitegloveitineraries.com";

describe("who is sent to a twin", () => {
  it("signed-out visitors to the six public pages and the four Find pages", () => {
    assert.equal(staticVariantFor(req(`${HOST}/`)), "/static-variant");
    for (const path of ["/about", "/contact", "/privacy", "/terms", "/assistant", "/display"]) {
      assert.equal(staticVariantFor(req(`${HOST}${path}`)), `/static-variant${path}`, path);
    }
    for (const slug of ["flights", "hotels", "car-rentals", "things-to-do"]) {
      assert.equal(staticVariantFor(req(`${HOST}/find/${slug}`)), `/static-variant/find/${slug}`, slug);
    }
    assert.equal(staticVariantFor(req(`${HOST}/about/`)), "/static-variant/about", "a trailing slash is the same page");
  });
  it("/app: the Welcome screen for somebody signed out with no remembered trip, with or without ?enter=1", () => {
    assert.equal(staticVariantFor(req(`${HOST}/app`)), "/static-variant/app");
    process.env.WGI_TRAVELER_CODES = "1";
    try {
      assert.equal(staticVariantFor(req(`${HOST}/app`)), "/static-variant/app-codes", "personal codes on: the Welcome screen with the personal-code box");
      assert.equal(staticVariantFor(req(`${HOST}/app`, { cookie: "wg-app-path=/i/abc/app" })), null);
    } finally {
      delete process.env.WGI_TRAVELER_CODES;
    }
    assert.equal(staticVariantFor(req(`${HOST}/app?enter=1`)), "/static-variant/app");
    assert.equal(staticVariantFor(req(`${HOST}/app?_rsc=x&enter=1`)), "/static-variant/app");
    assert.equal(staticVariantFor(req(`${HOST}/app`, { cookie: "wg-app-path=/i/abc/app" })), null, "a remembered trip redirects there");
    assert.equal(staticVariantFor(req(`${HOST}/app`, { cookie: "_ga=1; wg-app-path-other=1" })), "/static-variant/app");
    for (const url of [`${HOST}/app?enter=0`, `${HOST}/app?invitePage=2`, `${HOST}/app?enter=1&invitePage=1`, `${HOST}/app/settings`]) assert.equal(staticVariantFor(req(url)), null, url);
    assert.equal(staticVariantFor(req(`${HOST}/app`, { cookie: "white_glove_account=x" })), null, "signed in");
    assert.equal(staticVariantFor(req(`${HOST}/about?enter=1`)), null, "?enter=1 is /app's alone");
  });
  it("the browser's own page-data request (?_rsc=) is still the same page for everybody", () => {
    assert.equal(staticVariantFor(req(`${HOST}/about?_rsc=abc123`, { rsc: "1" })), "/static-variant/about");
  });
  it("?lang=he, es or en is the same page (the server renders English; the browser sets the badge and the problem link)", () => {
    for (const lang of ["he", "es", "en"]) {
      assert.equal(staticVariantFor(req(`${HOST}/?lang=${lang}`)), "/static-variant", lang);
      // /privacy in Spanish or Hebrew has its own prerendered copy, in that language.
      assert.equal(staticVariantFor(req(`${HOST}/privacy?lang=${lang}`)), lang === "en" ? "/static-variant/privacy" : `/static-variant/privacy/${lang}`, lang);
      assert.equal(staticVariantFor(req(`${HOST}/find/hotels?lang=${lang}`)), "/static-variant/find/hotels", lang);
      assert.equal(staticVariantFor(req(`${HOST}/app?enter=1&lang=${lang}`)), "/static-variant/app", lang);
    }
    for (const url of [`${HOST}/?lang=fr`, `${HOST}/?lang=`, `${HOST}/?lang=he&lang=es`, `${HOST}/terms?app=1&lang=he`, `${HOST}/?lang=he&to=Paris`]) {
      assert.equal(staticVariantFor(req(url)), null, url);
    }
  });
  it("/login with nothing of the visitor's own: the twin for this deployment's sign-in options", async () => {
    const { loginVariant } = await import("@/lib/static-variants");
    const saved = { ...process.env };
    try {
      for (const key of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER", "TWILIO_MESSAGING_SERVICE_SID"]) delete process.env[key];
      assert.equal(staticVariantFor(req(`${HOST}/login`)), "/static-variant/login/g0-s0");
      assert.equal(staticVariantFor(req(`${HOST}/login?lang=he`)), "/static-variant/login/g0-s0");
      assert.equal(loginVariant({ GOOGLE_CLIENT_ID: "a", GOOGLE_CLIENT_SECRET: " " }), "g0-s0", "both Google settings, as googleConfig asks");
      assert.equal(loginVariant({ GOOGLE_CLIENT_ID: "a", GOOGLE_CLIENT_SECRET: "b" }), "g1-s0");
      assert.equal(loginVariant({ TWILIO_ACCOUNT_SID: "a", TWILIO_AUTH_TOKEN: "b" }), "g0-s0", "Twilio needs a number or a messaging service");
      assert.equal(loginVariant({ TWILIO_ACCOUNT_SID: "a", TWILIO_AUTH_TOKEN: "b", TWILIO_MESSAGING_SERVICE_SID: "c" }), "g0-s1");
      assert.equal(loginVariant({ GOOGLE_CLIENT_ID: "a", GOOGLE_CLIENT_SECRET: "b", TWILIO_ACCOUNT_SID: "a", TWILIO_AUTH_TOKEN: "b", TWILIO_FROM_NUMBER: "+1" }), "g1-s1");
      for (const url of [`${HOST}/login?next=/app`, `${HOST}/login?google=denied`, `${HOST}/login?googleSays=x`]) assert.equal(staticVariantFor(req(url)), null, url);
      assert.equal(staticVariantFor(req(`${HOST}/login`, { cookie: "white_glove_account=x" })), null, "signed in");
    } finally {
      for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
      Object.assign(process.env, saved);
    }
  });
  it("loginVariant makes the same tests as the sign-in page", () => {
    const sms = readFileSync("lib/sms.ts", "utf8");
    assert.match(sms, /if \(!sid \|\| !token \|\| \(!from && !service\)\) return null;/);
    assert.match(readFileSync("lib/google-signin.ts", "utf8"), /return clientId && clientSecret \? \{ clientId, clientSecret \} : null;/);
    const page = readFileSync("app/login/page.tsx", "utf8");
    assert.match(page, /phoneSignupAvailable=\{smsConfigured\(\)\}/);
    assert.match(page, /googleAvailable=\{Boolean\(googleConfig\(\{ GOOGLE_CLIENT_ID: process\.env\.GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET: process\.env\.GOOGLE_CLIENT_SECRET \}\)\)\}/);
  });
  it("never with a query string that is the visitor's own: a search, a feedback link, ?app=1, a preview token", () => {
    for (const url of [`${HOST}/?to=Paris`, `${HOST}/contact?reason=app-feedback`, `${HOST}/terms?app=1`, `${HOST}/assistant?ask=hi`, `${HOST}/?preview=abcdefghijkl`, `${HOST}/find/hotels?destination=Rome`, `${HOST}/about?_rsc=a&x=1`]) {
      assert.equal(staticVariantFor(req(url)), null, url);
    }
  });
  it("never for anybody carrying one of the site's cookies — signed in, admin, or past the password gate", () => {
    for (const cookie of ["white_glove_account=x", "a=1; white_glove_site_access=y", "white_glove_admin=z", "white_glove_google=q"]) {
      assert.equal(staticVariantFor(req(`${HOST}/`, { cookie })), null, cookie);
    }
    assert.equal(staticVariantFor(req(`${HOST}/`, { cookie: "_ga=1" })), "/static-variant", "a cookie that is not the site's changes nothing");
  });
  it("never for a page without a twin, an unknown Find page, or a method that changes something", () => {
    for (const path of ["/itinerary", "/book", "/admin", "/find/unknown", "/find", "/i/12345678/app", "/api/health", "/command-center"]) {
      assert.equal(staticVariantFor(req(`${HOST}${path}`)), null, path);
    }
    assert.equal(staticVariantFor(req(`${HOST}/contact`, {}, "POST")), null);
    assert.equal(staticVariantFor(req(`${HOST}/about`, {}, "DELETE")), null);
  });
});

describe("the twin cannot be reached by address", () => {
  it("is recognized as the twin", () => {
    assert.ok(isStaticVariantPath("/static-variant"));
    assert.ok(isStaticVariantPath("/static-variant/about"));
    assert.ok(!isStaticVariantPath("/static-variants"));
    assert.ok(!isStaticVariantPath("/about"));
  });
  it("middleware answers 404 to it first, and rewrites only after the lock and redirects", () => {
    const source = readFileSync("middleware.ts", "utf8");
    const guard = source.indexOf("isStaticVariantPath(pathname)");
    const lock = source.indexOf("const lockRedirect = await siteLockRedirect(request, pathname);\n  if (lockRedirect) return lockRedirect;\n  // Negotiate");
    const rewrite = source.indexOf("staticVariantFor(request)");
    assert.ok(guard > 0 && guard < source.indexOf("app.whitegloveitineraries.com"), "the 404 comes before anything else");
    assert.ok(lock > 0 && rewrite > lock, "the rewrite is after the site lock");
    assert.match(source, /isStaticVariantPath\(pathname\)\) return new NextResponse\("Not found", \{ status: 404 \}\)/);
  });
});

describe("the twins are built for signed-out visitors only", () => {
  const pages = ["", "/app", "/app-codes", "/login/[variant]", "/about", "/contact", "/privacy", "/terms", "/assistant", "/display", "/find/[slug]"];
  it("exist, and read nothing from the request, so Next can prerender them", () => {
    for (const path of pages) {
      const file = `app/static-variant${path}/page.tsx`;
      assert.ok(existsSync(file), file);
      const source = readFileSync(file, "utf8");
      assert.doesNotMatch(source, /next\/headers|searchParams|currentBrand|force-dynamic|cookies\(|headers\(/, file);
      assert.match(source, /itineraries|ItinerariesHomeView|FindView|loginMetadata\(true\)/, `${file} is built for the itineraries brand`);
    }
  });
  it("the shared views read nothing from the request either", () => {
    for (const view of ["LoginView", "AppHomeView", "AboutView", "ContactView", "PrivacyView", "TermsView", "AssistantView", "FindView", "ItinerariesHomeView"]) {
      const source = readFileSync(`components/page-views/${view}.tsx`, "utf8");
      assert.doesNotMatch(source, /next\/headers|currentBrand|force-dynamic|cookies\(|headers\(/, view);
    }
  });
});

describe("what a shared cache is told", () => {
  it("a twin's answer goes out private, not 'keep it for a year', and nothing else is touched", async () => {
    const { keepNothingInSharedCaches } = await import("@/lib/static-variants");
    const page = () => new Response("<html></html>", { status: 200, headers: { "cache-control": "s-maxage=31536000", "content-type": "text/html" } });
    const twin = keepNothingInSharedCaches(req(`${HOST}/about`), page());
    assert.equal(twin.headers.get("cache-control"), "private, no-cache, max-age=0, must-revalidate");
    const { twinCacheControl } = await import("@/lib/static-variants");
    for (const url of [`${HOST}/login`, `${HOST}/?lang=he`, `${HOST}/privacy?lang=es`]) assert.equal(twinCacheControl(req(url)), "private, no-cache, no-store, max-age=0, must-revalidate", url);
    assert.equal(twinCacheControl(req(`${HOST}/privacy`)), "private, no-cache, max-age=0, must-revalidate");
    process.env.WGI_TRAVELER_CODES = "1";
    try { assert.equal(twinCacheControl(req(`${HOST}/app`)), "private, no-cache, no-store, max-age=0, must-revalidate"); } finally { delete process.env.WGI_TRAVELER_CODES; }
    assert.equal(twinCacheControl(req(`${HOST}/app`)), "private, no-cache, max-age=0, must-revalidate");
    assert.equal(await twin.text(), "<html></html>");
    assert.equal(keepNothingInSharedCaches(req(`${HOST}/packing`), page()).headers.get("cache-control"), "s-maxage=31536000", "a page with no twin is left alone");
    assert.equal(keepNothingInSharedCaches(req(`${HOST}/about`), new Response(null, { status: 307, headers: { location: "/login" } })).headers.get("location"), "/login");
  });
  it("the Worker applies it to everything the app answers", () => {
    const source = readFileSync("cloudflare-worker.ts", "utf8");
    assert.equal((source.match(/openNextWorker\.fetch\(/g) ?? []).length, 1, "one call, wrapped");
    assert.match(source, /keepNothingInSharedCaches\(request, await openNextWorker\.fetch\(request, env, ctx\)\)/);
  });
});

describe("a page that is already built is answered before Next starts", () => {
  it("the Worker's cache interception and regional cache are on, and the isolated preview is left alone", () => {
    const source = readFileSync("open-next.config.ts", "utf8");
    assert.match(source, /enableCacheInterception: true/);
    assert.match(source, /withRegionalCache\(r2IncrementalCache, \{ mode: "long-lived" \}\)/);
    assert.match(source, /process\.env\.WG_ISOLATED_PREVIEW === "1" \? incremental : \{/, "the preview uses its own R2 cache and not production D1");
    assert.match(source, /tagCache: d1NextTagCache/, "a save in the admin still refreshes a page: the tag cache is still asked");
  });
});

describe("the sign-in twins say what the sign-in page says", () => {
  it("the same titles", () => {
    const page = readFileSync("app/login/page.tsx", "utf8");
    const view = readFileSync("components/page-views/LoginView.tsx", "utf8");
    for (const title of ["Sign in to White Glove Itineraries", "Sign in to White Glove Kosher Travel"]) {
      assert.ok(page.includes(`"${title}"`), title);
      assert.ok(view.includes(`"${title}"`), title);
    }
  });
});
