import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { NextRequest } from "next/server";
import { duffelRefusal } from "@/lib/duffel-guard";
import { accessToken } from "@/lib/secure-access";
import { duffelPublicBookingEnabled } from "@/lib/duffel-public";
import { BOOKING_COOKIE, BOOKING_HOST, BOOKING_ORIGIN, bookingAccessKind, bookingSignature } from "@/lib/private-booking";

/**
 * Avraham, 7 December 2026: public booking goes only through the free affiliate
 * partners (Kayak, Stay22, Travelpayouts). Duffel must not be used for public
 * bookings. These tests hold the server-side refusal, who can still get in, and
 * that no public copy promises in-site flight checkout.
 */

const PUBLIC_HOST = "www.whitegloveitineraries.com";
const PASSWORD = "test-password-for-the-owner-only";
const SECRET = "separate-test-only-server-signing-secret";
const NOW = 1763760000;
const EXPIRES = NOW + 3600;

function env(t: { after: (fn: () => void) => void }, values: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(values)) {
    const original = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
    t.after(() => {
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    });
  }
}

function guard(host: string, cookies: Record<string, string> = {}, origin?: string) {
  const headers = new Headers({ host });
  if (origin) headers.set("origin", origin);
  return { headers, cookies: { get: (name: string) => (cookies[name] === undefined ? undefined : { value: cookies[name] }) } };
}

async function ownerCookie() {
  return `${EXPIRES}.${await bookingSignature(`access:${EXPIRES}:${PASSWORD}`)}`;
}

describe("Duffel API refuses the public on the server", () => {
  it("is off unless the server flag is explicitly on", (t) => {
    env(t, { WGI_DUFFEL_PUBLIC_BOOKING: undefined });
    assert.equal(duffelPublicBookingEnabled(), false);
    for (const value of ["", "0", "false", "off", "yes", "no"]) {
      process.env.WGI_DUFFEL_PUBLIC_BOOKING = value;
      assert.equal(duffelPublicBookingEnabled(), false, value);
    }
    for (const value of ["1", "true", "ON", " on "]) {
      process.env.WGI_DUFFEL_PUBLIC_BOOKING = value;
      assert.equal(duffelPublicBookingEnabled(), true, value);
    }
  });

  it("refuses an anonymous visitor on the public site, for reads and writes", async (t) => {
    env(t, { WGI_DUFFEL_PUBLIC_BOOKING: undefined });
    for (const options of [{}, { privateBooking: true }, { write: false }]) {
      assert.equal((await duffelRefusal(guard(PUBLIC_HOST), options))?.status, 404);
    }
  });

  it("refuses the public site even when the flag is on: the flag only concerns the booking host", async (t) => {
    env(t, { WGI_DUFFEL_PUBLIC_BOOKING: "1" });
    assert.equal((await duffelRefusal(guard(PUBLIC_HOST), { privateBooking: true }))?.status, 404);
  });

  it("refuses a forged or someone else's admin cookie", async (t) => {
    env(t, { WGI_DUFFEL_PUBLIC_BOOKING: undefined });
    assert.equal((await duffelRefusal(guard(PUBLIC_HOST, { white_glove_admin: "not-the-token" })))?.status, 404);
    assert.equal((await duffelRefusal(guard(PUBLIC_HOST, { white_glove_admin: "" })))?.status, 404);
  });

  it("still lets an admin session through, but only from this site", async (t) => {
    env(t, { WGI_DUFFEL_PUBLIC_BOOKING: undefined });
    const cookies = { white_glove_admin: accessToken("admin") ?? "" };
    assert.ok(cookies.white_glove_admin);
    assert.equal(await duffelRefusal(guard(PUBLIC_HOST, cookies, `https://${PUBLIC_HOST}`), {}), null);
    assert.equal((await duffelRefusal(guard(PUBLIC_HOST, cookies, "https://example.org")))?.status, 403);
  });

  it("on the booking host: the owner's password session works, guests and an open host are refused", async (t) => {
    env(t, {
      WGI_DUFFEL_PUBLIC_BOOKING: undefined,
      PRIVATE_BOOKING_PASSWORD: PASSWORD,
      PRIVATE_BOOKING_SIGNING_SECRET: SECRET,
      PRIVATE_BOOKING_PUBLIC: undefined,
    });
    t.mock.method(Date, "now", () => NOW * 1000);
    const owner = guard(BOOKING_HOST, { [BOOKING_COOKIE]: await ownerCookie() }, BOOKING_ORIGIN);
    assert.equal(await bookingAccessKind(owner), "owner");
    assert.equal(await duffelRefusal(owner, { privateBooking: true }), null);

    // No session at all: the same 404 as before.
    assert.equal((await duffelRefusal(guard(BOOKING_HOST, {}, BOOKING_ORIGIN), { privateBooking: true }))?.status, 404);

    // A guest-pass cookie. The pass lives in storage that is not configured in a
    // test, so it cannot validate: it must be turned away, never let in.
    const guestCookie = `g.${EXPIRES}.${"a".repeat(64)}`;
    const guest = guard(BOOKING_HOST, { [BOOKING_COOKIE]: guestCookie }, BOOKING_ORIGIN);
    assert.notEqual(await duffelRefusal(guest, { privateBooking: true }), null);

    // The whole host opened to everyone, with no cookie: refused with a clear reason.
    process.env.PRIVATE_BOOKING_PUBLIC = "true";
    const open = guard(BOOKING_HOST, {}, BOOKING_ORIGIN);
    assert.equal(await bookingAccessKind(open), "public");
    const refused = await duffelRefusal(open, { privateBooking: true });
    assert.equal(refused?.status, 403);
    assert.match(refused?.error ?? "", /not open to the public/);

    // The owner is still the owner on an opened host.
    assert.equal(await duffelRefusal(owner, { privateBooking: true }), null);

    // Turning the server flag on is the one thing that lets the public in.
    process.env.WGI_DUFFEL_PUBLIC_BOOKING = "1";
    assert.equal(await duffelRefusal(open, { privateBooking: true }), null);
  });

  it("refuses a guest session on the booking host when a guest pass is valid, until the flag is on", async (t) => {
    env(t, {
      WGI_DUFFEL_PUBLIC_BOOKING: undefined,
      PRIVATE_BOOKING_PASSWORD: PASSWORD,
      PRIVATE_BOOKING_SIGNING_SECRET: SECRET,
      PRIVATE_BOOKING_PUBLIC: undefined,
      UPSTASH_REDIS_REST_URL: "https://redis.example.com",
      UPSTASH_REDIS_REST_TOKEN: "test-local-only",
    });
    t.mock.method(Date, "now", () => NOW * 1000);
    const stored = `${EXPIRES}.${await bookingSignature(`guest-password:ABC`)}`;
    t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ result: stored })));
    const cookie = `g.${EXPIRES}.${await bookingSignature(`guest-access:${stored}`)}`;
    const guest = guard(BOOKING_HOST, { [BOOKING_COOKIE]: cookie }, BOOKING_ORIGIN);
    assert.equal(await bookingAccessKind(guest), "guest");
    const refused = await duffelRefusal(guest, { privateBooking: true });
    assert.equal(refused?.status, 403);
    process.env.WGI_DUFFEL_PUBLIC_BOOKING = "on";
    assert.equal(await duffelRefusal(guest, { privateBooking: true }), null);
  });
});

describe("every Duffel route is behind the server-side refusal", () => {
  const routes = [
    "app/api/flights/search/route.ts",
    "app/api/flights/price/route.ts",
    "app/api/flights/book/route.ts",
    "app/api/hotels/search/route.ts",
    "app/api/hotels/book/route.ts",
    "app/api/duffel/component-key/route.ts",
  ];

  it("calls duffelRefusal before anything else in the handler", () => {
    for (const route of routes) {
      const source = readFileSync(route, "utf8");
      const handler = source.slice(source.indexOf("export async function POST"));
      const guardAt = handler.indexOf("duffelRefusal(request");
      assert.ok(guardAt > 0, `${route} has no duffelRefusal`);
      assert.ok(guardAt < 120, `${route}: the refusal is not the first thing the handler does`);
      assert.ok(handler.indexOf("fetch(") < 0 || handler.indexOf("fetch(") > guardAt, route);
    }
  });

  it("hotel quote and rates go through the guarded stay-review handler", () => {
    for (const route of ["app/api/hotels/quote/route.ts", "app/api/hotels/rates/route.ts"]) {
      assert.match(readFileSync(route, "utf8"), /stayReview\(request/, route);
    }
    const handler = readFileSync("lib/duffel-stay-review-route.ts", "utf8");
    assert.match(handler, /duffelRefusal\(request, \{ privateBooking: true \}\)/);
  });

  it("the Assistant key route refuses guests as well", () => {
    const source = readFileSync("app/api/private-booking/assistant/route.ts", "utf8");
    assert.match(source, /duffelPublicBookingEnabled\(\)/);
    assert.match(source, /bookingAccessKind\(request\)\) !== "owner"/);
  });

  it("a public POST to each route is refused with 404 and never reaches Duffel", async (t) => {
    env(t, { WGI_DUFFEL_PUBLIC_BOOKING: undefined });
    let reachedDuffel = false;
    t.mock.method(globalThis, "fetch", async () => {
      reachedDuffel = true;
      return new Response("{}");
    });
    const modules = [
      await import("@/app/api/flights/search/route"),
      await import("@/app/api/flights/price/route"),
      await import("@/app/api/flights/book/route"),
      await import("@/app/api/hotels/search/route"),
      await import("@/app/api/hotels/book/route"),
      await import("@/app/api/duffel/component-key/route"),
    ];
    for (const route of modules) {
      const request = new NextRequest(`https://${PUBLIC_HOST}/api/x`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: `https://${PUBLIC_HOST}`, host: PUBLIC_HOST },
        body: JSON.stringify({ origin: "JFK", destination: "LHR" }),
      });
      const response = await route.POST(request);
      assert.equal(response.status, 404);
    }
    assert.equal(reachedDuffel, false);
  });

  it("the booking-host page and the middleware list stay as before (manage my booking is not closed)", () => {
    const middleware = readFileSync("middleware.ts", "utf8");
    assert.match(middleware, /"\/private-booking\/manage"/);
    const manage = readFileSync("app/private-booking/manage/page.tsx", "utf8");
    assert.doesNotMatch(manage, /duffelRefusal/);
  });
});

describe("public flight searches go to the affiliate partners", () => {
  it("the public flight router can only answer Kayak, and Duffel cannot be the seller to a visitor", async () => {
    const { publicFlightsVia, publicHotelsVia } = await import("@/lib/booking-partners");
    assert.equal(publicFlightsVia(), "kayak");
    assert.equal(publicHotelsVia(), "booking");
    const { weWouldBeTheSeller } = await import("@/lib/travel/engine");
    assert.equal(weWouldBeTheSeller("duffel", "flight"), true);
    assert.equal(weWouldBeTheSeller("travelpayouts", "flight"), false);
  });

  it("the home search opens Aviasales (Travelpayouts) or Kayak, never a checkout here", () => {
    const search = readFileSync("components/TravelSearch.tsx", "utf8");
    assert.match(search, /Compare on Kayak/);
    assert.match(search, /openSearch\("kayak"\)/);
    assert.doesNotMatch(search, /BookingSearch|FlightReview|\/api\/flights\/(search|price|book)|@duffel/);
  });

  it("the partner notice sends a turned-away booker to the partner flight page", async () => {
    const { PARTNER_FLIGHTS_HREF } = await import("@/lib/duffel-public");
    assert.equal(PARTNER_FLIGHTS_HREF, "https://www.whitegloveitineraries.com/find/flights");
    const page = readFileSync("app/private-booking/page.tsx", "utf8");
    assert.match(page, /BookingPartnerNotice/);
    assert.match(page, /=== "owner"/);
  });
});

function walk(dir: string, out: string[] = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

/** Strip comments, so a note explaining the rule is not mistaken for public copy. */
function withoutComments(source: string) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("public copy does not promise in-site flight checkout", () => {
  const privateOrAdmin = [/^app\/admin\//, /^app\/private-booking\//, /^app\/api\//, /^components\/admin\//];
  const duffelComponents = new Set([
    "components/AdminDuffelStays.tsx", "components/AdminDuffelTools.tsx", "components/BookingAssistant.tsx",
    "components/BookingSearch.tsx", "components/BookingSupport.tsx", "components/DuffelFlightFilters.tsx",
    "components/DuffelKeyTest.tsx", "components/FlightReview.tsx", "components/StayRateReview.tsx",
    "components/StayTestCheckout.tsx", "components/BookingPartnerNotice.tsx",
  ]);
  const publicSources = [...walk("app"), ...walk("components")].filter(
    (file) => /\.tsx$/.test(file) && !privateOrAdmin.some((re) => re.test(file)) && !duffelComponents.has(file),
  );

  it("finds the public pages and components it is meant to scan", () => {
    assert.ok(publicSources.length > 100);
    assert.ok(publicSources.includes("app/page.tsx"));
    assert.ok(publicSources.includes("components/TravelSearch.tsx"));
  });

  it("no public page or component names Duffel or imports the Duffel screens", () => {
    for (const file of publicSources) {
      const code = withoutComments(readFileSync(file, "utf8"));
      assert.doesNotMatch(code, /duffel/i, file);
    }
  });

  it("no public page or component sends a visitor to the in-site flight APIs", () => {
    for (const file of publicSources) {
      const code = withoutComments(readFileSync(file, "utf8"));
      assert.doesNotMatch(code, /\/api\/(flights\/(search|price|book)|hotels\/(search|book|rates|quote))|\/private-booking|\/admin\/duffel/, file);
    }
  });

  it("no public text promises booking or paying for flights on this site", () => {
    const promise = /\b(book|buy|pay for|purchase|ticket)\b[^.<>{}]{0,40}\b(flights?|airfare)\b[^.<>{}]{0,40}\b(here|on (this|our) (site|website)|in the site|without leaving|directly with us)\b/i;
    for (const file of [...publicSources, "public/llms.txt"]) {
      assert.doesNotMatch(withoutComments(readFileSync(file, "utf8")), promise, file);
    }
  });

  it("llms.txt says bookings happen with the partners, and does not mention Duffel", () => {
    const guide = readFileSync("public/llms.txt", "utf8");
    assert.match(guide, /does not sell flight tickets or take payment for flights/);
    assert.match(guide, /Kayak, Stay22 and Travelpayouts/);
    assert.match(guide, /complete the reservation and payment on their own sites/);
    assert.doesNotMatch(guide, /duffel/i);
  });

  it("the llms route serves the same file", () => {
    const route = readFileSync("app/site-overview.md/route.ts", "utf8");
    assert.match(route, /public\/llms\.txt/);
  });
});

describe("the deferral is written down", () => {
  it("docs/paid-upgrades-later.md lists Duffel public booking and what waits on it", () => {
    const doc = readFileSync("docs/paid-upgrades-later.md", "utf8");
    assert.match(doc, /Duffel public booking/);
    assert.match(doc, /Avraham/);
    assert.match(doc, /affiliate-only/);
    assert.match(doc, /F-025/);
    assert.match(doc, /WGI_DUFFEL_PUBLIC_BOOKING/);
  });

  it("AGENTS.md carries the rule for the next session", () => {
    const agents = readFileSync("AGENTS.md", "utf8");
    assert.match(agents, /DUFFEL IS NOT FOR PUBLIC BOOKING/);
  });
});
