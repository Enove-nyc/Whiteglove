import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const APP = readFileSync("components/companion/CompanionApp.tsx", "utf8");

/**
 * The controls a traveller taps with a thumb, in a street, in a hurry.
 *
 * An outside audit of the client app named this one specifically: "several
 * inline underlined buttons with zero padding and 11–12.5-pixel text,
 * including document-sharing and note actions. On a phone these are difficult
 * touch targets." It was right, and it had missed the worst two — Call and
 * Directions on a booking row, which are the only controls in the whole app
 * somebody uses while standing outside the hotel rather than sitting down.
 *
 * TAP_INLINE is the answer already in this file: padding out to a real target,
 * pulled back with an equal negative margin, so the control grows and the
 * layout around it does not move.
 */
describe("every underlined control in the client app is big enough to hit", () => {
  it("no underlined control is left without a tap target", () => {
    /**
     * Read per style object rather than per line: some of these are one-line
     * inline styles and some are multi-line blocks, and what matters is that
     * the object carrying `textDecoration: "underline"` also carries the
     * padding. Anything underlined here is a control — this file uses the
     * underline for nothing else.
     */
    const objects = APP.split(/style=\{\{/).slice(1).map((chunk) => chunk.split("}}")[0]);
    const underlined = objects.filter((o) => /textDecoration: "underline"/.test(o));
    // Call and Directions are round 44px icon links now (parity 2.0.7), so two fewer underlined words than before.
    assert.ok(underlined.length >= 4, `expected the underlined controls to still be here, found ${underlined.length}`);
    const bare = underlined.filter((o) => !o.includes("TAP_INLINE"));
    assert.deepEqual(bare, [], `underlined controls with no tap target: ${bare.map((o) => o.slice(0, 70)).join(" | ")}`);
  });

  it("TAP_INLINE is still a real target that costs no layout", () => {
    // 13px above and below a 12.5px line is a 38px box, and the negative
    // margin has to match the padding exactly or every row it sits in shifts.
    assert.match(APP, /const TAP_INLINE = \{ padding: "13px 8px", margin: "-13px -8px" \}/);
  });

  it("Call and Directions are 44px icon links that cannot be mistaken for each other", () => {
    // Parity 2.0.7 swapped the two underlined words for icons (a phone and a route arrow). Each is a real 44px target, they sit
    // 12px apart so the zones never touch, and each says what it is, and which stay it is for, in its aria-label and title.
    assert.match(APP, /const WALLET_ROW_ICON = \{[^}]*width: 44, height: 44/);
    const row = APP.slice(APP.indexOf("{r.phone && ("));
    assert.match(row.slice(0, 1800), /tel:\$\{r\.phone/);
    assert.match(row.slice(0, 1800), /name="phone"/);
    assert.match(row.slice(0, 2600), /name="directions"/);
    assert.match(APP, /gap: 12, marginTop: 2 \}\}>\s*\{r\.phone && \(/);
    assert.match(APP, /aria-label=\{`\$\{wc\.call\}: /);
    assert.match(APP, /aria-label=\{`\$\{wc\.directions\}: /);
  });
});
