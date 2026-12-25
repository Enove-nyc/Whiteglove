import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { rewriteClockText, wantsHour12 } from "../lib/clock-display";

describe("display clock", () => {
  it("follows the saved 12 or 24 hour choice, and auto follows the page language", () => {
    assert.equal(wantsHour12("auto", "en"), true);
    assert.equal(wantsHour12("auto", "es"), false);
    assert.equal(wantsHour12("auto", "he"), false);
    assert.equal(wantsHour12("24", "en"), false);
    assert.equal(wantsHour12("12", "he"), true);
  });

  it("rewrites trip times both ways", () => {
    assert.equal(rewriteClockText("6:30 PM", false), "18:30");
    assert.equal(rewriteClockText("Leave by 3:30 PM", false), "Leave by 15:30");
    assert.equal(rewriteClockText("12:05 AM", false), "00:05");
    assert.equal(rewriteClockText("18:30", true), "6:30 PM");
    assert.equal(rewriteClockText("00:05", true), "12:05 AM");
    assert.equal(rewriteClockText("6:30 PM", true), "6:30 PM");
    assert.equal(rewriteClockText("Room 12", true), "Room 12");
  });
});
