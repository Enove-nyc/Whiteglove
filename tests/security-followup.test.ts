/**
 * Security follow-up: revocable account sessions (Tester #567 B1), the login
 * address key (N2), constant-time cron secret checks (#569 N2), and masked
 * codes plus code-point clipping in push previews (#569 N3).
 */
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { createHmac } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { redisServerAvailable, startLoopback, type Loopback } from "./helpers/upstash-loopback";

const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolveOriginal = loader._resolveFilename;
loader._resolveFilename = function (request: string, ...rest: unknown[]) {
  return request === "server-only" ? path.join(__dirname, "helpers", "empty-module.cjs") : resolveOriginal.call(this, request, ...rest);
};

const SECRET = "test-session-secret-0123456789abcdef";
const legacy = (email: string) => encodeURIComponent(email) + "." + createHmac("sha256", SECRET).update(email).digest("base64url");
const available = redisServerAvailable();
let lb: Loopback;

describe("security follow-up", { skip: !available && "redis-server is not installed" }, () => {
  before(async () => {
    lb = await startLoopback();
    process.env.UPSTASH_REDIS_REST_URL = lb.url;
    process.env.UPSTASH_REDIS_REST_TOKEN = lb.token;
    process.env.WHITE_GLOVE_SESSION_SECRET = SECRET;
  });
  after(async () => { await lb.stop(); });

  test("B1: a copied new-format cookie stops working after logout; another device stays signed in", async () => {
    const r = await import("../lib/account-session-revocation");
    const { parseAccountSession } = await import("../lib/account-session");
    const phone = await r.mintAccountCookie("dana@example.com");
    const laptop = await r.mintAccountCookie("dana@example.com");
    assert.equal((await r.parseAccountCookie(phone))?.kind, "session");
    assert.equal(parseAccountSession(phone), "dana@example.com", "sync readers understand the new format");
    assert.equal((await r.checkAccountCookie(phone)).revoked, false);
    const { POST } = await import("../app/api/account/logout/route");
    const res = await POST(new Request("https://whitegloveitineraries.com/api/account/logout", { method: "POST", headers: { cookie: "a=1; white_glove_account=" + phone } }));
    assert.equal(res.status, 200);
    assert.equal((await r.checkAccountCookie(phone)).revoked, true, "the copied cookie is revoked");
    assert.equal((await r.checkAccountCookie(laptop)).revoked, false, "the other device keeps its own session");
    const guard = await r.guardAccountCookie(new Request("https://whitegloveitineraries.com/app", { headers: { cookie: "lang=he; white_glove_account=" + phone } }));
    assert.equal(guard.revoked, true);
    assert.equal(guard.request.headers.get("cookie"), "lang=he");
  });

  test("B1 on Workers: the browser sends the cookie percent-encoded once more (%40 as %2540); logout still revokes it and the guard drops it", async () => {
    const r = await import("../lib/account-session-revocation");
    const phone = await r.mintAccountCookie("dana.b@example.com");
    const browserSent = encodeURIComponent(phone);
    assert.ok(browserSent.includes("%2540"), "the browser form differs from the minted form");
    assert.equal((await r.checkAccountCookie(phone)).revoked, false);
    const { POST } = await import("../app/api/account/logout/route");
    const res = await POST(new Request("https://whitegloveitineraries.com/api/account/logout", { method: "POST", headers: { cookie: "white_glove_account=" + browserSent } }));
    assert.equal(res.status, 200);
    assert.equal((await r.checkAccountCookie(phone)).revoked, true, "revoked through the encoded header");
    const guard = await r.guardAccountCookie(new Request("https://whitegloveitineraries.com/api/account/me", { headers: { cookie: "white_glove_account=" + browserSent } }));
    assert.equal(guard.revoked, true, "the guard sees the encoded replay as revoked");
    assert.equal(guard.request.headers.get("cookie"), null);
    const old = legacy("eli.b@example.com");
    const oldGuard = await r.guardAccountCookie(new Request("https://whitegloveitineraries.com/app", { headers: { cookie: "white_glove_account=" + encodeURIComponent(old) } }));
    assert.equal(oldGuard.upgradeEmail, "eli.b@example.com", "an encoded old-format cookie is recognized for upgrade");
  });

  test("B1 migration: an old cookie keeps working and is upgraded, until that account logs out", async () => {
    const r = await import("../lib/account-session-revocation");
    const old = legacy("eli@example.com");
    const before = await r.guardAccountCookie(new Request("https://whitegloveitineraries.com/app", { headers: { cookie: "white_glove_account=" + old } }));
    assert.equal(before.revoked, false);
    assert.equal(before.upgradeEmail, "eli@example.com");
    const upgraded = await r.upgradedAccountCookie("eli@example.com");
    assert.ok(upgraded && upgraded.startsWith("white_glove_account=eli%40example.com.sid_") && upgraded.includes("HttpOnly"));
    await r.revokeAccountCookie(old);
    assert.equal((await r.checkAccountCookie(old)).revoked, true, "old-format copies die with the logout");
    const fresh = await r.mintAccountCookie("eli@example.com");
    assert.equal((await r.checkAccountCookie(fresh)).revoked, false, "signing in again works");
    assert.equal((await r.checkAccountCookie(legacy("other@example.com"))).revoked, false, "other accounts are untouched");
  });

  test("B1: a session id cannot be swapped, dropped or forged", async () => {
    const r = await import("../lib/account-session-revocation");
    const { parseAccountSession } = await import("../lib/account-session");
    const a = await r.mintAccountCookie("noa@example.com");
    const b = await r.mintAccountCookie("noa@example.com");
    const pa = a.split("."); const pb = b.split(".");
    const swapped = [pa[0], pb[1], pa[2]].join(".");
    assert.equal(await r.parseAccountCookie(swapped), null);
    assert.equal(parseAccountSession(swapped), null);
    const dropped = pa[0] + "." + pa[2];
    assert.equal(parseAccountSession(dropped), null);
    const invented = pa[0] + ".sid_" + "0".repeat(32) + "." + pa[2];
    assert.equal(parseAccountSession(invented), null);
  });

  test("N2: the address key is CF-Connecting-IP on Cloudflare, whatever X-Forwarded-For says", async () => {
    const { requesterKey } = await import("../lib/rate-limit");
    assert.equal(requesterKey(new Headers({ "cf-connecting-ip": "198.51.100.7", "x-forwarded-for": "1.1.1.1" })), "198.51.100.7");
    assert.equal(requesterKey(new Headers({ "cf-connecting-ip": "198.51.100.7", "x-forwarded-for": "::1" })), "198.51.100.7");
    assert.equal(requesterKey(new Headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" })), "203.0.113.9");
    assert.equal(requesterKey(new Headers()), "unknown");
  });

  test("N2: login attempts refused by the email limit still count toward the address limit", async () => {
    const { POST } = await import("../app/api/account/login/route");
    const attempt = (email: string) => POST(new Request("https://whitegloveitineraries.com/api/account/login", {
      method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.44" },
      body: JSON.stringify({ email, password: "wrong-password-1" }),
    }) as never);
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await attempt("spray-one@example.invalid")).status);
    assert.equal(statuses[10], 429);
    assert.equal((await attempt("spray-two@example.invalid")).status, 429, "a different email from the same address is refused");
  });

  test("#569 N2: cron secret checks are constant-time and still accept only the right secret", async () => {
    const { bearerMatches } = await import("../lib/cron-auth");
    assert.equal(bearerMatches("Bearer s3cret-value", "s3cret-value"), true);
    assert.equal(bearerMatches("Bearer s3cret-valuX", "s3cret-value"), false);
    assert.equal(bearerMatches("Bearer s3cret-value-longer", "s3cret-value"), false);
    assert.equal(bearerMatches("s3cret-value", "s3cret-value"), false);
    assert.equal(bearerMatches(null, "s3cret-value"), false);
    assert.equal(bearerMatches("Bearer ", ""), false);
    const { readFileSync } = await import("node:fs");
    for (const f of ["push-check", "health", "media-list", "flight-status", "trip-alerts", "trip-reminders"]) {
      const src = readFileSync("app/api/cron/" + f + "/route.ts", "utf8");
      assert.ok(src.includes("bearerMatches("), f);
      assert.ok(!/authorization"\)\s*!==/.test(src), f + " has no plain compare");
    }
  });

  test("codes are masked in previews, sender and text stay; clipping never splits an emoji", async () => {
    const { maskCodes } = await import("../lib/fcm-notify");
    const M = "\u2022\u2022\u2022\u2022\u2022\u2022";
    assert.equal(maskCodes("Your code is 482913, see you at 7"), "Your code is " + M + ", see you at 7");
    assert.equal(maskCodes("code 482 913"), "code " + M);
    assert.equal(maskCodes("my code: ABCD-EFGH-JK"), "my code: " + M);
    assert.equal(maskCodes("use 7K3M9PQ2RT please"), "use " + M + " please");
    assert.equal(maskCodes("Meet at gate 12, room 305"), "Meet at gate 12, room 305");
    assert.equal(maskCodes("Flight LY001 at 10:30 tomorrow"), "Flight LY001 at 10:30 tomorrow");
    assert.equal(maskCodes("Happy birthday Moshe"), "Happy birthday Moshe");
  });

  test("share ids are masked in previews; dates, rooms, flights, orders and phones stay readable", async () => {
    const { maskCodes } = await import("../lib/fcm-notify");
    const M = "\u2022\u2022\u2022\u2022\u2022\u2022";
    assert.equal(maskCodes("open https://www.whitegloveitineraries.com/t/JPCbW8YF-Nm-wdx0BQFi/app now"), "open https://www.whitegloveitineraries.com/t/" + M + "/app now");
    assert.equal(maskCodes("trip 8ikd-MD9mRAKO6F7aWYt link"), "trip " + M + " link");
    assert.equal(maskCodes("door Abcdefghij1234567890"), "door " + M);
    for (const plain of ["See you 2027-06-13", "June 13 2027", "Room 1204", "flight 1234", "order #45678", "call +1 718 555 0142", "Meet at gate 12, room 305", "PIN 12 34", "123456"]) {
      assert.equal(maskCodes(plain), plain);
    }
    assert.equal(maskCodes("Your login code is 482913"), "Your login code is " + M);
    assert.equal(maskCodes("verification code: 482 913"), "verification code: " + M);
    const { clipPushText } = await import("../lib/fcm-notify");
    const emoji = String.fromCodePoint(0x1f600);
    const cut = clipPushText("a".repeat(8) + emoji + "bbb", 10);
    assert.equal(cut, "a".repeat(8) + emoji + "\u2026");
    for (const ch of [cut]) assert.equal(Array.from(ch).some((c) => { const n = c.charCodeAt(0); return c.length === 1 && n >= 0xd800 && n <= 0xdfff; }), false, "no lone surrogate");
    assert.equal(clipPushText("short", 10), "short");
    assert.equal(clipPushText("abcdefghijkl", 5), "abcd\u2026");
  });
});
