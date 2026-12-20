/** The website twin of the app's Contact support (POST /api/support). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isPublicPage } from "@/lib/public-access";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("/contact/support is public, brand-aware and linked from the contact page", () => {
  assert.equal(isPublicPage("/contact/support"), true);
  const page = read("app/contact/support/page.tsx");
  assert.match(page, /export async function generateMetadata/);
  assert.match(page, /currentBrand\(\)/);
  assert.match(page, /White Glove Itineraries/);
  assert.match(read("components/page-views/ContactView.tsx"), /href="\/contact\/support"/);
});

test("the web form posts the app's exact body to /api/support, one clientMessageId per message", () => {
  const form = read("components/SupportForm.tsx");
  assert.match(form, /fetch\("\/api\/support"/);
  for (const field of ["type", "photo:", "diagnostics:", "clientMessageId:", "locale:"]) assert.ok(form.includes(field), field);
  assert.match(form, /clientMessageId\.current \?\?= crypto\.randomUUID\(\)/);
  assert.match(form, /image\/jpeg/);
  assert.match(form, /role="alert"/);
});

test("support photos are never served by GET /api/media", () => {
  assert.match(read("lib/chat-media-access.ts"), /scope\.kind === "support"\) return/);
  assert.match(read("app/api/admin/support/photo/route.ts"), /isValidAccessToken\("admin"/);
});
