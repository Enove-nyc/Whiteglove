import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { destinationPhotoFor } from "@/lib/destination-photos";
import { readWalletConfig } from "@/lib/google-wallet";

const ROOT = process.cwd();

describe("Redesign pass 2 (items 1, 3, 4, 5, 8)", () => {
  it("destinationPhotoFor returns credited local WebP photos for known destinations and null for unmatched titles", () => {
    const como = destinationPhotoFor("QA preview: Lake Como");
    assert.ok(como);
    assert.equal(como.src, "/photos/home-lake-como-1200.webp");
    assert.equal(como.creditAuthor, "Ray in Manila");
    assert.equal(como.creditLicense, "CC BY 2.0");
    assert.ok(fs.existsSync(path.join(ROOT, "public", como.src)));

    const rome = destinationPhotoFor("Family week in Rome");
    assert.ok(rome);
    assert.ok(fs.existsSync(path.join(ROOT, "public", rome.src)));

    const heComo = destinationPhotoFor("סוף שבוע באגם קומו");
    assert.ok(heComo);
    assert.equal(heComo.id, "home-lake-como");

    assert.equal(destinationPhotoFor("Fold test"), null);
    assert.equal(destinationPhotoFor(""), null);
  });

  it("bottom tab bar uses wrapping labels with no truncate/ellipsis clipping", () => {
    const src = fs.readFileSync(path.join(ROOT, "components/companion/FamilyTripShell.tsx"), "utf8");
    const tabBarStart = src.indexOf('data-testid="trip-tab-bar"');
    const tabBarEnd = src.indexOf("</nav>", tabBarStart);
    const tabBar = src.slice(tabBarStart, tabBarEnd);
    const css = fs.readFileSync(path.join(ROOT, "app/globals.css"), "utf8");
    assert.ok(css.includes('[data-testid="trip-tab-bar"] button > span:last-child { white-space: normal; overflow-wrap: break-word; text-overflow: clip;'));
    assert.ok(!tabBar.includes("truncate"));
    assert.ok(!tabBar.includes("text-ellipsis"));
  });

  it("trip header uses destination photo, WHITE GLOVE eyebrow, serif title wrapping without ellipsis, and glass icon buttons", () => {
    const src = fs.readFileSync(path.join(ROOT, "components/companion/FamilyTripShell.tsx"), "utf8");
    assert.ok(src.includes('data-testid="trip-photo-header"'));
    assert.ok(src.includes("WHITE GLOVE"));
    assert.ok(src.includes('loading="lazy"'));
    assert.ok(src.includes('data-testid="today-itinerary-toggle"'));
    assert.ok(src.includes("bg-[#B5563A] text-[#FBF6EE]"));
    const nameIdx = src.indexOf('data-testid="header-trip-name"');
    const nameLine = src.slice(nameIdx, nameIdx + 220);
    assert.ok(nameLine.includes("font-serif"));
    assert.ok(nameLine.includes("whitespace-normal break-words"));
    assert.ok(!nameLine.includes("truncate"));
  });

  it("Round 5 lows fixed: pinned pill padding, booking-terms non-prefetch anchor, sample trip call 200, dark summary flex-wrap", () => {
    const pinSrc = fs.readFileSync(path.join(ROOT, "components/companion/ChatStopPin.tsx"), "utf8");
    assert.ok(pinSrc.includes('padding: "6px 14px"'));

    const bsSrc = fs.readFileSync(path.join(ROOT, "components/BookingSupport.tsx"), "utf8");
    assert.ok(!bsSrc.includes('<Link className="underline" href="/private-booking/booking-terms">'));

    const callSrc = fs.readFileSync(path.join(ROOT, "lib/trip-call-route.ts"), "utf8");
    assert.ok(callSrc.includes('code === "sample"'));

    const ftsSrc = fs.readFileSync(path.join(ROOT, "components/companion/FamilyTripShell.tsx"), "utf8");
    assert.ok(ftsSrc.includes("flex flex-col items-start gap-2.5 sm:flex-row"));
    assert.ok(ftsSrc.includes("aspect-square shrink-0 self-start"));
    assert.ok(ftsSrc.includes("width: 44, height: 44, minWidth: 44, minHeight: 44"));
  });

  it("readWalletConfig caches parsed config for unchanged WGI_CONFIG", () => {
    const prev = process.env.WGI_CONFIG;
    try {
      process.env.WGI_CONFIG = JSON.stringify({
        WALLET: {
          issuerId: "3388000000000000000",
          client_email: "wallet@example.iam.gserviceaccount.com",
          private_key: "-----BEGIN PRIVATE KEY-----\nTEST\n-----END PRIVATE KEY-----",
        },
      });
      const first = readWalletConfig();
      const second = readWalletConfig();
      assert.ok(first);
      assert.equal(first, second, "same cached object reference returned when WGI_CONFIG is unchanged");
    } finally {
      if (prev === undefined) delete process.env.WGI_CONFIG;
      else process.env.WGI_CONFIG = prev;
    }
  });

  it("Messages tab uses a compact header while Trip tab keeps the full photo header", () => {
    const src = fs.readFileSync(path.join(ROOT, "components/companion/FamilyTripShell.tsx"), "utf8");
    assert.ok(src.includes('const compactHeader = screen === "messages";'));
    assert.ok(src.includes('compactHeader ? "min-h-[60px]" : "min-h-[156px]"'));
  });

  it("smart-import server error reasons are localized in EN, ES, and HE with distinct non-empty copy and Hebrew RTL alert markup", async () => {
    const { IMPORT_ERROR_COPY, importErrorFor } = await import("@/lib/smart-import-errors");
    const codes = Object.keys(IMPORT_ERROR_COPY.en) as Array<keyof typeof IMPORT_ERROR_COPY.en>;
    assert.ok(codes.length >= 8);
    for (const code of codes) {
      const en = importErrorFor(code, "en").trim();
      const es = importErrorFor(code, "es").trim();
      const he = importErrorFor(code, "he").trim();
      assert.ok(en.length > 0, `en empty for ${code}`);
      assert.ok(es.length > 0, `es empty for ${code}`);
      assert.ok(he.length > 0, `he empty for ${code}`);
      assert.notEqual(en, es, `en === es for ${code}`);
      assert.notEqual(en, he, `en === he for ${code}`);
      assert.notEqual(es, he, `es === he for ${code}`);
      assert.match(he, /[\u0590-\u05FF]/, `he missing Hebrew script for ${code}`);
    }
    const panelSrc = fs.readFileSync(path.join(ROOT, "components/SmartImportPanel.tsx"), "utf8");
    assert.ok(panelSrc.includes('role="alert" lang={/') && panelSrc.includes('? "he" : undefined}') && panelSrc.includes('? "rtl" : undefined}'));
  });
});
