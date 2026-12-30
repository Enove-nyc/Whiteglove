
import { chromium } from "playwright";
import fs from "node:fs";
import { execSync } from "node:child_process";

const BASE = "https://web-pro-1-whiteglove.whitegloveitineraries.workers.dev";
const OUT = "/workspace/wgi-notes/evidence-redesign";
fs.mkdirSync(OUT, { recursive: true });

// Verify POST /api/native/v1/password/forgot live
const forgotRes = await fetch(BASE + "/api/native/v1/password/forgot", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email: "nonexistent-qa-check@example.com" }),
});
console.log("POST /api/native/v1/password/forgot:", forgotRes.status, await forgotRes.text());

const seedText = fs.readFileSync("/workspace/wgi-notes/secure/preview-qa-seed-temp-2026-12-27.txt", "utf8");
const getVar = (k) => (seedText.match(new RegExp("^" + k + "=(.+)$", "m")) || [])[1]?.trim();
const email = getVar("ORGANIZER_EMAIL");
const password = getVar("ORGANIZER_PASSWORD");
const shareId = getVar("TRIP_SHARE_ID") || "crJefXAdchrkk0dT11wO";

// Find installed chromium binary
let executablePath;
try {
  const found = execSync("find /home/box/.cache/ms-playwright /root/.cache/ms-playwright /usr/bin -maxdepth 4 -type f \\( -name 'chrome' -o -name 'chrome-headless-shell' -o -name 'chromium*' \\) 2>/dev/null | head -n 1").toString().trim();
  if (found) executablePath = found;
} catch {}
console.log("Using browser:", executablePath || "default");

const browser = await chromium.launch({ headless: true, executablePath: "/opt/google/chrome/chrome" });

async function capture(name, url, viewport, lang, scale200 = false) {
  const ctx = await browser.newContext({
    viewport,
    locale: lang === "he" ? "he-IL" : lang === "es" ? "es-ES" : "en-US",
  });
  const page = await ctx.newPage();
  await page.goto(BASE + "/login", { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForTimeout(600);
  await page.evaluate(async ({ email, password }) => {
    await fetch("/api/account/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
  }, { email, password });
  await page.context().addCookies([{ name: "wg_lang", value: lang, url: BASE }]);
  await page.goto(BASE + url, { waitUntil: "networkidle", timeout: 35000 }).catch(() => {});
  await page.waitForTimeout(1200);
  if (scale200) {
    await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    await page.waitForTimeout(500);
  }
  await page.screenshot({ path: OUT + "/" + name, fullPage: false });
  await ctx.close();
  console.log("Captured:", name);
}

const tripUrl = "/i/" + shareId + "/app";
await capture("trip-es-desktop.png", tripUrl, { width: 1440, height: 900 }, "es");
await capture("trip-es-mobile.png", tripUrl, { width: 390, height: 844 }, "es");
await capture("trip-he-desktop.png", tripUrl, { width: 1440, height: 900 }, "he");
await capture("trip-he-mobile.png", tripUrl, { width: 390, height: 844 }, "he");
await capture("trip-en-mobile-200pct.png", tripUrl, { width: 390, height: 844 }, "en", true);

await browser.close();
