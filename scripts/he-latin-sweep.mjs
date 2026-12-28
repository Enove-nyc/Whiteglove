import { setTimeout as delay } from "node:timers/promises";
// Renders the main routes with ?lang=he and flags visible text nodes that are still Latin-only.
// Usage: node scripts/he-latin-sweep.mjs <base-url> [lang]
import { chromium } from "playwright";
import { appendFileSync, writeFileSync } from "node:fs";

const base = (process.argv[2] || "http://127.0.0.1:3000").replace(/\/$/, "");
const lang = process.argv[3] || "he";
const routes = [
  "/",
  "/login",
  "/login?mode=signup",
  "/about",
  "/contact",
  "/terms",
  "/privacy",
  "/delete-account",
  "/sample-itineraries",
  "/sample-itineraries/three-days-in-rome",
  "/account",
  "/app",
  "/assistant",
  "/esim",
  "/follow-flight",
  "/show-card",
  "/itinerary",
  "/join",
  "/offline",
  "/this-page-does-not-exist-qa",
  "/i/crJefXAdchrkk0dT11wO",
  "/i/crJefXAdchrkk0dT11wO/app",
];

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({
  userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  viewport: { width: 390, height: 844 },
});
page.setDefaultTimeout(25000);
page.setDefaultNavigationTimeout(30000);

const out = process.env.SWEEP_OUT || "/tmp/he-sweep-live.jsonl";
writeFileSync(out, "");
const report = [];
for (const route of routes) {
  const sep = route.includes("?") ? "&" : "?";
  const url = base + route + sep + "lang=" + lang;
  try {
    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForTimeout(3500);
    const latin = await page.evaluate(() => {
      const skip = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE"]);
      const found = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const parent = node.parentElement;
        if (!parent || skip.has(parent.tagName)) continue;
        const style = getComputedStyle(parent);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const text = (node.nodeValue || "").replace(/\s+/g, " ").trim();
        if (!text) continue;
        if (/[\u0590-\u05FF]/.test(text)) continue;
        if (!/[A-Za-z]/.test(text)) continue;
        found.push(text);
      }
      return found;
    });
    const counts = {};
    for (const text of latin) counts[text] = (counts[text] || 0) + 1;
    report.push({ route, status: response?.status() ?? 0, finalUrl: page.url(), latin: Object.entries(counts) });
    console.log(route, response?.status(), "latin", Object.keys(counts).length);
    appendFileSync(out, JSON.stringify(report[report.length - 1]) + "\n");
  } catch (error) {
    report.push({ route, error: String(error) });
    console.log(route, "ERROR", String(error).split("\n")[0]);
    appendFileSync(out, JSON.stringify(report[report.length - 1]) + "\n");
  }
  await page.waitForTimeout(11000);
}
await browser.close();
console.log(JSON.stringify(report, null, 2));
