// Rebuilds the Chrome Web Store screenshots locally.
// popup.png is composed from extension/popup.html and public/icon-512.png.
// save-page.png is a 1280x800 capture of the signed-in /save page.
// Usage: node extension/store-screenshots.mjs
// Optional: SAVE_PAGE_URL and a cookie jar are not required for popup.png.
// save-page.png is captured only when SAVE_PAGE_URL is set.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "extension/store-screenshots");
await mkdir(outDir, { recursive: true });

const popup = await readFile(join(root, "extension/popup.html"), "utf8");
const icon = await sharp(join(root, "public/icon-512.png")).resize(96, 96).png().toBuffer();
const cardHtml = popup
  .replace("<script src=\"popup.js\"></script>", "")
  .replace('<p id="page-title"></p>', '<p id="page-title">Lake Como hotel</p>')
  .replace("</style>", "body { width: 520px; } main { padding: 28px 32px 36px; } h1 { font-size: 28px; } p { font-size: 22px; } button { min-height: 64px; font-size: 22px; }</style>");

const chrome = process.env.CHROME || "/usr/bin/google-chrome";
function shot(html, width, height, file) {
  return new Promise((resolve, reject) => {
    const child = spawn(chrome, [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      `--window-size=${width},${height}`,
      `--screenshot=${file}`,
      "data:text/html;charset=utf-8," + encodeURIComponent(html),
    ], { stdio: "ignore" });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error("chrome exited " + code))));
  });
}

const cardFile = "/tmp/wgi-extension-popup-card.png";
await shot(cardHtml, 520, 280, cardFile);
const card = await sharp(cardFile).png().toBuffer();
const background = await sharp({
  create: { width: 1280, height: 800, channels: 3, background: "#152447" },
}).png().toBuffer();

const title = Buffer.from(`<svg width="1280" height="800" xmlns="http://www.w3.org/2000/svg">
  <text x="640" y="210" text-anchor="middle" font-family="Georgia, serif" font-size="54" fill="#f7f4ee">White Glove Itineraries</text>
  <text x="640" y="258" text-anchor="middle" font-family="system-ui, sans-serif" font-size="26" fill="#d4b56a">Save a booking from any site into a trip</text>
  <rect x="0" y="784" width="1280" height="16" fill="#c4a15a"/>
</svg>`);

await sharp(background)
  .composite([
    { input: icon, top: 48, left: 592 },
    { input: title, top: 0, left: 0 },
    { input: card, top: 300, left: 380 },
  ])
  .png()
  .toFile(join(outDir, "popup.png"));

if (process.env.SAVE_PAGE_URL) {
  const file = join(outDir, "save-page.png");
  await new Promise((resolve, reject) => {
    const child = spawn(chrome, [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--window-size=1280,800",
      `--screenshot=${file}`,
      process.env.SAVE_PAGE_URL,
    ], { stdio: "ignore" });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error("chrome exited " + code))));
  });
  console.log("Wrote extension/store-screenshots/save-page.png");
} else {
  console.log("Skipped save-page.png. Set SAVE_PAGE_URL to a signed-in /save page to capture it locally.");
}
console.log("Wrote extension/store-screenshots/popup.png");
