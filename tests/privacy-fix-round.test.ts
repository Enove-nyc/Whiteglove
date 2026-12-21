/**
 * PR #574 fix round (Tester report pr-574): B1 Spanish and Hebrew /privacy from
 * prerendered copies, <html lang> on those pages, N2 /api/account/me after
 * deletion, N3 a repeat /api/account/delete.
 */
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { readFileSync } from "node:fs";
import { after, before, describe, test } from "node:test";
import { staticVariantFor } from "../lib/static-variants";
import { pageMainLang, wantsDocumentLang, withDocumentLang, withDocumentLangResponse } from "../lib/document-lang";

const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolveOriginal = loader._resolveFilename;
loader._resolveFilename = function (request: string, ...rest: unknown[]) {
  return request === "server-only" ? path.join(__dirname, "helpers", "empty-module.cjs") : resolveOriginal.call(this, request, ...rest);
};

const WWW = "https://www.whitegloveitineraries.com";
const read = (p: string) => readFileSync(p, "utf8");

describe("PR #574 fix round: prerendered Spanish and Hebrew /privacy (B1)", () => {
  const req = (url: string, cookie?: string) => new Request(url, { headers: cookie ? { cookie } : {} });
  test("signed out, es and he get their own prerendered copy; en keeps the English one", () => {
    assert.equal(staticVariantFor(req(WWW + "/privacy")), "/static-variant/privacy");
    assert.equal(staticVariantFor(req(WWW + "/privacy?lang=en")), "/static-variant/privacy");
    assert.equal(staticVariantFor(req(WWW + "/privacy?lang=es")), "/static-variant/privacy/es");
    assert.equal(staticVariantFor(req(WWW + "/privacy?lang=he")), "/static-variant/privacy/he");
    assert.equal(staticVariantFor(req(WWW + "/privacy?lang=he&_rsc=abc")), "/static-variant/privacy/he");
  });
  test("a signed-in visitor, the in-app page and other queries still go to the page itself", () => {
    assert.equal(staticVariantFor(req(WWW + "/privacy?lang=es", "white_glove_account=x")), null);
    assert.equal(staticVariantFor(req(WWW + "/privacy?lang=he&app=1")), "/static-variant/privacy/app/he");
    assert.equal(staticVariantFor(req(WWW + "/privacy?lang=he&app=2")), null);
    assert.equal(staticVariantFor(req(WWW + "/privacy?lang=fr")), null);
    assert.equal(staticVariantFor(req(WWW + "/privacy?lang=es&lang=he")), null);
  });
  test("the copies render the same PrivacyView as /privacy, in that language", () => {
    const page = read("app/static-variant/privacy/[lang]/page.tsx");
    assert.match(page, /<PrivacyView brand="itineraries" pageLang=\{picked\} \/>/);
    assert.match(page, /\{ lang: "es" \}, \{ lang: "he" \}/);
    assert.match(page, /dynamicParams = false/);
  });
});

describe("PR #574 fix round: <html lang> on Spanish and Hebrew pages", () => {
  const doc = (main: string) => `<!DOCTYPE html><html lang="en" class="h-full antialiased"><head></head><body>${main}</body></html>`;
  test("Spanish: lang=es; Hebrew: lang=he and dir=rtl; English unchanged", () => {
    assert.equal(withDocumentLang(doc('<main lang="es" dir="ltr" class="x">')), doc('<main lang="es" dir="ltr" class="x">').replace('<html lang="en"', '<html lang="es"'));
    assert.match(withDocumentLang(doc('<main lang="he" dir="rtl">')), /^<!DOCTYPE html><html lang="he" dir="rtl" class="h-full antialiased">/);
    assert.equal(withDocumentLang(doc('<main class="x">')), doc('<main class="x">'));
    assert.equal(pageMainLang(doc('<main lang="he" dir="rtl">')), "he");
  });
  test("only /privacy and /delete-account with ?lang=es or ?lang=he", () => {
    assert.equal(wantsDocumentLang({ method: "GET", url: WWW + "/privacy?lang=he" }), true);
    assert.equal(wantsDocumentLang({ method: "GET", url: WWW + "/delete-account/?lang=es" }), true);
    assert.equal(wantsDocumentLang({ method: "GET", url: WWW + "/privacy" }), false);
    assert.equal(wantsDocumentLang({ method: "GET", url: WWW + "/terms?lang=he" }), false);
    assert.equal(wantsDocumentLang({ method: "POST", url: WWW + "/privacy?lang=he" }), false);
  });
  test("a Next answer is rewritten; other answers pass through", async () => {
    const html = doc('<main lang="es" dir="ltr">Hola</main>');
    const res = await withDocumentLangResponse(new Request(WWW + "/privacy?lang=es&app=1"), new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } }));
    assert.match(await res.text(), /<html lang="es" class/);
    const other = new Response(html, { headers: { "content-type": "text/html" } });
    assert.equal(await withDocumentLangResponse(new Request(WWW + "/privacy"), other), other);
  });
  test("the build sets it on the prerendered es and he copies, and the Worker on Next answers", () => {
    assert.match(read("scripts/prerendered-assets.ts"), /static-variant\\\/\(privacy\|delete-account\)\\\/\(es\|he\)/);
    assert.match(read("scripts/prerendered-assets.ts"), /withDocumentLang\(readFileSync/);
    assert.match(read("cloudflare-worker.ts"), /return withDocumentLangResponse\(request, answer\)/);
  });
});

describe("PR #574 fix round: deleted account's old cookie (N2, N3)", () => {
  const saved = { url: process.env.UPSTASH_REDIS_REST_URL, token: process.env.UPSTASH_REDIS_REST_TOKEN };
  const realFetch = globalThis.fetch;
  after(() => {
    globalThis.fetch = realFetch;
    if (saved.url === undefined) delete process.env.UPSTASH_REDIS_REST_URL; else process.env.UPSTASH_REDIS_REST_URL = saved.url;
    if (saved.token === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN; else process.env.UPSTASH_REDIS_REST_TOKEN = saved.token;
  });

  test("accountRecordGone: true only when the store answered and the record is gone", async () => {
    const core = await import("../lib/account-core");
    process.env.UPSTASH_REDIS_REST_URL = "https://store.test";
    process.env.UPSTASH_REDIS_REST_TOKEN = "t";
    const sent: unknown[] = [];
    const answer = (body: unknown, status = 200) => {
      globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
        sent.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
      }) as typeof fetch;
    };
    answer({ result: 1 });
    assert.equal(await core.accountRecordGone("Dana@Example.com"), false, "record present");
    assert.deepEqual(sent.at(-1), ["EXISTS", core.accountKey("dana@example.com")]);
    answer({ result: 0 });
    assert.equal(await core.accountRecordGone("dana@example.com"), true, "record deleted");
    answer({ error: "boom" }, 500);
    assert.equal(await core.accountRecordGone("dana@example.com"), false, "store error: fail open");
    globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;
    assert.equal(await core.accountRecordGone("dana@example.com"), false, "store unreachable: fail open");
    delete process.env.UPSTASH_REDIS_REST_URL;
    assert.equal(await core.accountRecordGone("dana@example.com"), false, "no store: fail open");
  });

  test("N2: /api/account/me answers signed out for a deleted account and clears the cookie", () => {
    const me = read("app/api/account/me/route.ts");
    assert.match(me, /const deleted = Boolean\(sessionEmail\) && !account && \(await accountRecordGone\(sessionEmail!\)\)/);
    assert.match(me, /signedIn: Boolean\(sessionEmail\) && !deleted/);
    assert.match(me, /sessionEmail: deleted \? null : sessionEmail/);
    assert.match(me, /if \(deleted\) response\.cookies\.set\(accountCookieName\(\), "", \{ maxAge: 0, path: "\/" \}\)/);
  });

  test("N3: a repeat /api/account/delete answers 404 nothing_to_delete", () => {
    const del = read("app/api/account/delete/route.ts");
    assert.match(del, /if \(await accountRecordGone\(email\)\)/);
    assert.match(del, /code: "nothing_to_delete"[^\n]*status: 404/);
    assert.ok(del.indexOf("accountRecordGone(email)") < del.indexOf("deleteWalletOwner(email)"), "checked before anything is removed");
  });
});
