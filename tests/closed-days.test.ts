import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { closedDaysFor, closedDayWarningFor } from "../lib/closed-days";

describe("closed-day warnings", () => {
  it("knows the Vatican Museums close on Sundays", () => {
    assert.deepEqual(closedDaysFor("The Vatican Museums and the Sistine Chapel"), [0]);
    assert.equal(closedDayWarningFor("The Vatican Museums and the Sistine Chapel", "2027-05-02")?.day, "2027-05-02");
    assert.equal(closedDayWarningFor("The Vatican Museums and the Sistine Chapel", "2027-05-30"), undefined);
    assert.equal(closedDayWarningFor("The Vatican Museums and the Sistine Chapel", "2027-05-05"), undefined);
  });

  it("warns when Villa del Balbianello falls on a Wednesday", () => {
    assert.deepEqual(closedDaysFor("Villa del Balbianello"), [1, 3]);
    assert.match(closedDayWarningFor("Villa del Balbianello", "2027-06-16")?.reason ?? "", /Mondays and Wednesdays/);
  });
});
