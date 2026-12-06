import assert from "node:assert/strict";
import { test } from "node:test";
import { bookingReminderTime } from "../lib/booking-reminder";

test("booking reminder uses the booking's local time", () => {
  assert.equal(bookingReminderTime("2027-01-10T14:00", "America/New_York"), Date.parse("2027-01-10T19:00:00Z"));
  assert.equal(bookingReminderTime("2027-07-10T14:00", "America/New_York"), Date.parse("2027-07-10T18:00:00Z"));
  assert.equal(bookingReminderTime("2027-07-10T14:00", "Europe/Paris"), Date.parse("2027-07-10T12:00:00Z"));
});

test("invalid or ambiguous wall-clock times cannot schedule an email", () => {
  for (const local of ["2027-03-14T02:15", "2027-11-07T01:15", "2027-02-30T14:00", "2027-01-10T24:00"]) {
    assert.equal(bookingReminderTime(local, "America/New_York"), null);
  }
  assert.equal(bookingReminderTime("2027-01-10T14:00", "Not/A_Zone"), null);
});
