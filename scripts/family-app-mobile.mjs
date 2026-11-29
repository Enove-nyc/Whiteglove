import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

const base = process.env.APP_TEST_URL || "http://127.0.0.1:3012";
const artifacts = process.env.APP_TEST_ARTIFACTS || "/tmp/family-app-mobile";
await mkdir(artifacts, { recursive: true });
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
  headless: true,
});
try {
  for (const [width, height] of [[360, 640], [390, 844], [430, 932]]) {
    const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(base + "/app?enter=1");
    await page.getByRole("heading", { name: "Welcome", exact: true }).waitFor();
    await page.getByRole("link", { name: "Explore a sample trip" }).click();
    const nav = page.getByRole("navigation", { name: "Trip navigation" });
    await nav.waitFor();
    const verifyNav = async () => {
      const rect = await nav.boundingBox();
      assert.ok(rect && Math.abs(rect.y + rect.height - height) < 2, "Navigation must stay at viewport bottom");
      assert.equal((await nav.innerText()).replace(/\s+/g, " "), "Itinerary Chat Wallet Updates");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "No horizontal page overflow");
    };
    await verifyNav();
    await page.getByLabel("Find anything in this trip").fill("boarding pass");
    await page.getByRole("link",{name:/Sample boarding pass/}).first().waitFor();
    await page.getByLabel("Find anything in this trip").fill("");
    await page.getByRole("button",{name:"Daily map and directions"}).click();
    await page.getByRole("button",{name:"Hide daily locations"}).click();
    assert.equal(await page.getByRole("navigation", {name:"Trip workspace"}).count(), 0);
    await page.getByRole("button", {name:"Next day",exact:true}).click();
    await page.getByRole("heading", { name: "Monday 14 June" }).waitFor();
    await page.getByRole("button", {name:"Previous day",exact:true}).click();
    await page.getByRole("heading", { name: "Sunday 13 June" }).waitFor();
    await page.getByRole("button", { name: "Monday 14 June", exact: true }).click();
    await page.getByRole("heading", { name: "Monday 14 June" }).waitFor();
    await verifyNav();
    await page.getByRole("button", { name: "First day", exact: true }).click();
    await page.getByRole("heading", { name: "Sunday 13 June" }).waitFor();
    await page.screenshot({ path: artifacts + "/itinerary-" + width + ".png" });
    await nav.getByRole("button", { name: "Chat", exact: true }).click();
    await page.getByRole("heading", { name: "Family chat", exact: true }).waitFor();
    await verifyNav();
    await page.screenshot({ path: artifacts + "/chat-" + width + ".png" });
    await nav.getByRole("button", { name: "Wallet", exact: true }).click();
    await page.getByRole("heading", { name: "Travel documents" }).waitFor();
    await verifyNav();
    await page.screenshot({ path: artifacts + "/wallet-" + width + ".png" });
    await page.getByRole("link", { name: /Sample boarding pass/ }).click();
    await page.getByRole("button", { name: /close/i }).first().waitFor();
    await page.getByRole("button", { name: /close/i }).first().click();
    await nav.getByRole("button", { name: "Updates", exact: true }).click();
    await page.getByRole("heading", { name: "You’re all caught up" }).waitFor();
    await verifyNav();
    await page.screenshot({ path: artifacts + "/updates-" + width + ".png" });
    await page.getByRole("button", { name: "Account and settings" }).click();
    await page.getByText("My packing checklist",{exact:false}).click();
    const checkbox = page.getByRole("checkbox").first();
    await checkbox.check();
    assert.ok(await checkbox.isChecked());
    await page.getByRole("link", { name: "Privacy policy" }).click();
    await page.getByRole("button", { name: "‹ Back" }).waitFor();
    await page.getByRole("button", { name: "‹ Back" }).click();
    await page.getByRole("heading", { name: "Account", exact: true }).waitFor();
    await page.screenshot({ path: artifacts + "/account-" + width + ".png" });
    await page.getByRole("link", { name: "All trips", exact: false }).last().click();
    await page.getByRole("heading", { name: "Welcome", exact: true }).waitFor();
    assert.deepEqual(errors, [], "No browser errors");
    console.log(`PASS ${width} × ${height}: day switching, fixed navigation, chat, ticket preview, updates, privacy, trip exit`);
    await page.close();
  }
} finally {
  await browser.close();
}
