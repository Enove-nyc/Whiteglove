import assert from "node:assert/strict";
import test from "node:test";
import { maskCodes } from "@/lib/fcm-notify";

const M = "\u2022\u2022\u2022\u2022\u2022\u2022";

test("a 4 to 8 digit number labeled as a code is masked (en, es, he)", () => {
  const cases: [string, string][] = [
    ["The door code is 4821", "The door code is " + M],
    ["door code: 48213", "door code: " + M],
    ["Gate code 1234 at the back", "Gate code " + M + " at the back"],
    ["access code 90871", "access code " + M],
    ["PIN 4821", "PIN " + M],
    ["PIN: 4821", "PIN: " + M],
    ["pin code 73920", "pin code " + M],
    ["passcode 1234", "passcode " + M],
    ["Your verification code is 4821", "Your verification code is " + M],
    ["login code 12345678", "login code " + M],
    ["El código de la puerta es 4821", "El código de la puerta es " + M],
    ["código de acceso: 5521", "código de acceso: " + M],
    ["Tu código es 48213", "Tu código es " + M],
    ["קוד דלת 4821", "קוד דלת " + M],
    ["קוד הכניסה הוא 4821", "קוד הכניסה הוא " + M],
    ["קוד כניסה 4821", "קוד כניסה " + M],
    ["קוד גישה: 12345", "קוד גישה: " + M],
    ["הקוד הוא 4821", "הקוד הוא " + M],
  ];
  for (const [input, want] of cases) assert.equal(maskCodes(input), want, input);
});

test("a bare 6-digit number with no label stays, and so do rooms, gates and flights", () => {
  for (const plain of ["123456", "See you at 482913", "Room 1204", "Meet at gate 12", "flight 1234", "PIN 12 34", "order #45678"]) {
    assert.equal(maskCodes(plain), plain);
  }
  // Existing behavior stays: a labeled 6-digit code with a space is masked.
  assert.equal(maskCodes("code 482 913"), "code " + M);
});
