import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deletePacking } from "@/lib/packing-checklist-store";
import { deleteWalletOwner } from "@/lib/account-wallet-store";
import { privacyLang, privacyDir } from "@/lib/privacy-lang";
import { staticVariantFor } from "@/lib/static-variants";

const read = (p: string) => readFileSync(p, "utf8");

describe("account deletion removes packing ticks and Wallet files", () => {
  it("delete-data removes each trip member's packing ticks and trip Wallet files, and the account's Wallet files with the account", () => {
    const src = read("app/api/account/delete-data/route.ts");
    const confirm = src.slice(src.indexOf("const deleted = {"));
    assert.match(confirm, /if \(await deletePacking\(group, memberId\)\) deleted\.packingLists \+= 1;/);
    assert.match(confirm, /deleted\.walletFiles \+= await deleteWalletOwner\(memberWalletOwner\(group, memberId\)\);/);
    const account = confirm.slice(confirm.indexOf("if (includesAccount && subject.accountEmail)"));
    assert.ok(account.indexOf("deleteWalletOwner(subject.accountEmail)") < account.indexOf("deleteAccount(subject.accountEmail)"), "Wallet files go before the account record");
  });

  it("the account settings delete removes Wallet files and packing ticks before the account", () => {
    const src = read("app/api/account/delete/route.ts");
    assert.match(src, /await deleteWalletOwner\(email\);/);
    assert.match(src, /await deletePacking\(m\.group, m\.id\)/);
    assert.ok(src.indexOf("deleteWalletOwner(email)") < src.indexOf("await deleteAccount(email)"));
  });

  it("deletePacking deletes that member's packing hash", async () => {
    const calls: unknown[] = [];
    const before = { url: process.env.UPSTASH_REDIS_REST_URL, token: process.env.UPSTASH_REDIS_REST_TOKEN, fetch: globalThis.fetch };
    process.env.UPSTASH_REDIS_REST_URL = "https://upstash.test";
    process.env.UPSTASH_REDIS_REST_TOKEN = "t";
    globalThis.fetch = (async (_u: unknown, init?: { body?: string }) => {
      calls.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ result: 1 }), { status: 200 });
    }) as typeof fetch;
    try {
      assert.equal(await deletePacking("g1", "m1"), true);
      assert.deepEqual(calls, [["DEL", "wgi:packing:g1:m1"]]);
    } finally {
      globalThis.fetch = before.fetch;
      if (before.url === undefined) delete process.env.UPSTASH_REDIS_REST_URL; else process.env.UPSTASH_REDIS_REST_URL = before.url;
      if (before.token === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN; else process.env.UPSTASH_REDIS_REST_TOKEN = before.token;
    }
  });

  it("deleteWalletOwner removes nothing and does not fail where there is no file store", async () => {
    const before = process.env.MEDIA_STORE;
    delete process.env.MEDIA_STORE;
    try {
      assert.equal(await deleteWalletOwner("qa@example.com"), 0);
    } finally {
      if (before !== undefined) process.env.MEDIA_STORE = before;
    }
  });
});

describe("privacy and deletion pages in English, Spanish and Hebrew", () => {
  it("reads the language from ?lang=", () => {
    assert.equal(privacyLang("es"), "es");
    assert.equal(privacyLang("he"), "he");
    assert.equal(privacyLang("fr"), "en");
    assert.equal(privacyLang(undefined), "en");
    assert.equal(privacyDir("he"), "rtl");
    assert.equal(privacyDir("es"), "ltr");
  });

  it("serves Spanish and Hebrew privacy from their own prerendered copies, not the English one", () => {
    const req = (url: string) => new Request(url);
    assert.equal(staticVariantFor(req("https://www.whitegloveitineraries.com/privacy?lang=he")), "/static-variant/privacy/he");
    assert.equal(staticVariantFor(req("https://www.whitegloveitineraries.com/privacy?lang=es")), "/static-variant/privacy/es");
  });

  it("Hebrew pages are marked Hebrew and right to left", () => {
    for (const p of ["components/page-views/LocalizedPrivacy.tsx", "components/page-views/LocalizedDeleteAccount.tsx"]) {
      assert.match(read(p), /<main lang=\{lang\} dir=\{/, p);
    }
  });

  it("explains Wallet files, voice calls, AI features, maps and place search, and push tokens", () => {
    const en = read("components/AppPrivacyNotice.tsx");
    for (const s of ["uploads a copy to your account", "LiveKit", "Gemini", "OpenStreetMap", "Nominatim", "push token"]) assert.ok(en.includes(s), s);
    assert.doesNotMatch(en, /not uploaded to our servers/);
    const loc = read("lib/privacy-localized-copy.ts");
    for (const s of ["LiveKit", "Gemini", "OpenStreetMap", "Nominatim", "push"]) assert.ok(loc.includes(s), s);
    assert.doesNotMatch(loc, /no se suben a nuestros servidores|לא מועלים לשרתים/);
  });

  it("points to Settings, Delete my data in the app, in all three languages", () => {
    assert.match(read("components/page-views/DeleteAccountView.tsx").replaceAll("&rarr;", "→"), /Settings → Delete my data/);
    const loc = read("lib/delete-account-localized-copy.ts");
    assert.ok(loc.includes("Ajustes → Eliminar mis datos"));
    assert.ok(loc.includes("הגדרות ← מחיקת הנתונים שלי"));
  });

  it("uses American spelling and no beta, testing or advisor wording in the new copy", () => {
    const all = ["components/AppPrivacyNotice.tsx", "app/delete-account/page.tsx", "components/page-views/DeleteAccountView.tsx", "lib/privacy-localized-copy.ts", "lib/delete-account-localized-copy.ts"].map(read).join("\n");
    assert.doesNotMatch(all, /\b(beta|advisor|organis|colour)\b/i);
  });

  it("serves signed-out /delete-account from a prerendered copy in English, Spanish and Hebrew", () => {
    const host = "https://www.whitegloveitineraries.com";
    const req = (url: string, cookie?: string) => new Request(url, { headers: cookie ? { cookie } : {} });
    assert.equal(staticVariantFor(req(host + "/delete-account")), "/static-variant/delete-account");
    assert.equal(staticVariantFor(req(host + "/delete-account?lang=en")), "/static-variant/delete-account");
    assert.equal(staticVariantFor(req(host + "/delete-account?lang=es")), "/static-variant/delete-account/es");
    assert.equal(staticVariantFor(req(host + "/delete-account?lang=he")), "/static-variant/delete-account/he");
    assert.equal(staticVariantFor(req(host + "/delete-account", "white_glove_account=x")), null, "signed in");
    assert.equal(staticVariantFor(req(host + "/delete-account?next=/app")), null, "other query");
    for (const f of ["app/static-variant/delete-account/page.tsx", "app/static-variant/delete-account/[lang]/page.tsx"]) {
      assert.doesNotMatch(read(f), /next\/headers|searchParams|cookies\(|force-dynamic/, f);
    }
  });
});
