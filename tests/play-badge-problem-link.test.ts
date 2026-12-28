/**
 * P554-01: the footer "Found a problem? Tell us" link keeps the page language.
 * The language comes from the same source as the badge row (useSiteLang, which reads
 * ?lang= in the browser after hydration), and the link is built from it.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { problemContactHref, siteLang } from "@/components/GooglePlayBadge";

test("the problem link keeps ?lang=he and ?lang=es, and stays /contact in English", () => {
  assert.equal(problemContactHref(siteLang("he")), "/contact/support?lang=he");
  assert.equal(problemContactHref(siteLang("es")), "/contact/support?lang=es");
  assert.equal(problemContactHref(siteLang("en")), "/contact/support");
  assert.equal(problemContactHref(siteLang(null)), "/contact/support");
  assert.equal(problemContactHref(siteLang("fr")), "/contact/support");
});

test("the footer problem link uses that href with the badge row's language", () => {
  const footer = readFileSync("components/Footer.tsx", "utf8");
  assert.match(footer, /const locale = useSiteLang\(\);/);
  assert.match(footer, /<Link href=\{problemContactHref\(locale\)\}/);
  assert.doesNotMatch(footer, /<Link href="\/contact" className="inline-flex min-h-11 items-center text-sm text-slate-300 underline/);
  const badge = readFileSync("components/GooglePlayBadge.tsx", "utf8");
  assert.match(badge, /useSyncExternalStore\(subscribe, readLang, serverLang\)/);
});
