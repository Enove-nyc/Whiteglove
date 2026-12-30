import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { describe, it } from "node:test";

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

describe("light green accent tokens replace #C6A15B site-wide", () => {
  it("defines the exact warm cream, terracotta and espresso tokens (and readable green status tokens) in app/globals.css", () => {
    const css = readFileSync("app/globals.css", "utf8");
    assert.match(css, /--cream:\s*#F6F0E6;/);
    assert.match(css, /--surface:\s*#FFFCF7;/);
    assert.match(css, /--ink:\s*#2E211A;/);
    assert.match(css, /--accent-fill:\s*#B5563A;/);
    assert.match(css, /--accent-text:\s*#9A4529;/);
    assert.match(css, /--accent-text-dark:\s*#E8C9B4;/);
    assert.match(css, /--accent-tint:\s*#F3E2D8;/);
    assert.match(css, /--accent-tint-dark:\s*#3A261D;/);
    assert.match(css, /--status-green-text:\s*#1F5C3C;/);
    assert.match(css, /--status-green-bg:\s*#E3F2E8;/);
    assert.doesNotMatch(css, /#C6A15B/i);
  });

  it("leaves no #C6A15B, its darker/lighter variants or its rgba() form in app, components, lib, data, public or middleware", () => {
    // P575-02: the old check looked only for the literal C6A15B in four folders, and missed
    // rgba(198, 161, 91, ...), #6B4A1C, #D8BC7A, data/ and middleware.ts.
    const out = execSync("rg -i -e 'C6A15B' -e '6B4A1C' -e 'D8BC7A' -e 'B89048' -e 'DFC886' -e '198, ?161, ?91' app components lib data public middleware.ts || true", { encoding: "utf8" }).trim();
    assert.equal(out, "", "Found remaining gold:\n" + out);
  });

  it("leaves no other gold or brown accent literals found in the #575 polish sweep", () => {
    const out = execSync("rg -i -e '795A26' -e 'A3782F' -e '8F6C3A' -e 'B99A62' -e 'E8C985' -e 'EAD5A5' -e 'F6EDDB' -e 'F9F4E8' -e '8A6A2B' app components lib data public middleware.ts || true", { encoding: "utf8" }).trim();
    assert.equal(out, "", "Found remaining gold or brown accents:\n" + out);
  });

  it("meets WCAG AA contrast (>= 4.5:1) in light and dark modes", () => {
    assert.ok(contrast("#9A4529", "#FFFCF7") >= 4.5, "terracotta ink on card");
    assert.ok(contrast("#9A4529", "#F6F0E6") >= 4.5, "terracotta ink on canvas");
    assert.ok(contrast("#9A4529", "#F3E2D8") >= 4.5, "terracotta ink on tint");
    assert.ok(contrast("#FFFFFF", "#B5563A") >= 4.5, "white on terracotta fill");
    assert.ok(contrast("#E8C9B4", "#2A1E17") >= 4.5, "eyebrow on espresso header");
    assert.ok(contrast("#E59A80", "#1C1511") >= 4.5, "dark terracotta ink on dark canvas");
    assert.ok(contrast("#1F5C3C", "#E3F2E8") >= 4.5, "readable status green on status green bg");
  });
});
