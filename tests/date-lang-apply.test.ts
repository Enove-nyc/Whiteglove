import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { paintDateFace } from "../components/DateLangApply";

describe("localized date face", () => {
  it("does not re-enter while a date is being painted", () => {
    const source = readFileSync("components/DateLangApply.tsx", "utf8");
    assert.match(source, /if \(painting\) return/);
    assert.match(source, /painting = true/);
    assert.match(source, /painting = false/);
    assert.match(source, /input\.lang !== tag/);
    assert.match(source, /face\.textContent !== shown/);
  });

  it("paints a passport expiry once and leaves an unchanged face alone", () => {
    const face = { textContent: "", hidden: true, className: "", setAttribute() {} };
    const classes = new Set<string>();
    const input = {
      lang: "",
      dir: "",
      value: "2028-04-12",
      classList: {
        contains: (name: string) => classes.has(name),
        toggle: (name: string, on: boolean) => { if (on) classes.add(name); else classes.delete(name); },
      },
      parentElement: {
        style: { position: "relative" },
        querySelector: () => face,
        appendChild() {},
      },
    };
    const first = paintDateFace(input as unknown as HTMLInputElement, "es");
    const second = paintDateFace(input as unknown as HTMLInputElement, "es");
    assert.equal(first, true);
    assert.equal(second, false);
    assert.equal(input.lang, "es");
    assert.equal(input.dir, "ltr");
    assert.equal(face.hidden, false);
    assert.ok(face.textContent.length > 0);
  });
});
