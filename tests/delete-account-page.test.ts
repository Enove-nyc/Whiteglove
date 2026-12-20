import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The English wording lives in the shared view, which the page and its prerendered twin both render.
const PAGE = readFileSync("app/delete-account/page.tsx", "utf8") + readFileSync("components/page-views/DeleteAccountView.tsx", "utf8");
const PANEL = readFileSync("components/DeleteAccountPanel.tsx", "utf8");
const PRIVACY = readFileSync("components/page-views/PrivacyView.tsx", "utf8");

describe("/delete-account (Google Play data-deletion URL)", () => {
  it("explains the in-app steps and what gets deleted", () => {
    assert.match(PAGE.replaceAll("&rarr;", "→"), /Settings → Delete my data/);
    assert.match(PAGE, /Clear my data/);
    assert.match(PAGE, /packing checklist ticks/);
    assert.match(PAGE, /Wallet files kept on your account/);
    assert.match(PAGE, /What gets deleted/);
    assert.match(PAGE, /photos and voice notes/);
    assert.match(PAGE, /push tokens/);
  });
  it("offers signed-out visitors only an email request — never an unauthenticated delete", () => {
    assert.match(PAGE, /mailto:\$\{CONTACT\}\?subject=/);
    assert.match(PAGE, /contact@whitegloveitineraries\.com/);
    assert.match(PAGE, /account \? <DeleteAccountPanel/);
    assert.doesNotMatch(PAGE, /<form/);
  });
  it("signed-in delete is two steps: preview, then type DELETE, wired to the confirmed route", () => {
    assert.match(PANEL, /\/api\/account\/delete-data/);
    assert.match(PANEL, /step: "preview"/);
    assert.match(PANEL, /step: "confirm".*confirm: "DELETE".*confirmToken/);
    assert.match(PANEL, /typed !== "DELETE"/);
    assert.match(PANEL, /role="alert"/);
  });
  it("is linked from the privacy page's account-deletion section", () => {
    const section = PRIVACY.slice(PRIVACY.indexOf('id="account-deletion"'));
    assert.match(section.slice(0, 1500), /href="\/delete-account"/);
  });
  it("is open to the public (the allow-list), not just to the owner", async () => {
    const { isPublicPage } = await import("../lib/public-access");
    assert.equal(isPublicPage("/delete-account"), true);
  });
  it("uses American spelling and no advisor copy", () => {
    assert.doesNotMatch(PAGE + PANEL, /advisor|organis|colour|cancell/i);
  });
});
