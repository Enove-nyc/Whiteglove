import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  connectionAlert,
  failedReminderAlert,
  homeAlerts,
  homeGreeting,
  messageAlert,
  recentBookings,
  remindersDueToday,
  upcomingDepartures,
} from "@/lib/admin-home";
import type { FlightItinerary } from "@/lib/flight-itinerary";

const NOW = new Date("2026-12-07T18:00:00.000Z"); // 1:00 PM in New York

function itinerary(over: Partial<FlightItinerary> = {}): FlightItinerary {
  return {
    id: "itin-1",
    shareId: "share-1",
    title: "",
    passengers: "Hale",
    reference: "",
    notes: "",
    createdAt: "2026-12-02T15:00:00.000Z",
    legs: [
      {
        id: "leg-1",
        airline: "Test",
        flightNumber: "T1",
        from: "JFK — New York",
        to: "MXP — Milan",
        departDate: "2026-12-09",
        departTime: "18:00",
        arriveDate: "2026-12-10",
        arriveTime: "08:00",
        cabin: "",
        confirmation: "",
        notes: "",
      },
    ],
    ...over,
  };
}

describe("admin home", () => {
  it("greets by the time of day in New York", () => {
    assert.equal(homeGreeting(NOW), "Good afternoon");
    assert.equal(homeGreeting(new Date("2026-12-07T14:00:00.000Z")), "Good morning");
  });

  it("lists the next departure and skips a trip that already left", () => {
    const rows = upcomingDepartures(
      [itinerary(), itinerary({ id: "old", passengers: "Past", legs: [{ ...itinerary().legs[0], id: "old-leg", departDate: "2026-12-01" }] })],
      [{ id: "r1", itineraryId: "itin-1", kind: "Flight check-in", local: "2026-12-08T16:00", zone: "America/New_York", due: 0, status: "scheduled" }],
      NOW,
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.secondary, "Hale");
    assert.equal(rows[0]?.tertiary, "JFK → MXP");
    assert.equal(rows[0]?.status, "Check-in scheduled");
  });

  it("shows only reminders due today, and an empty list is empty", () => {
    const due = remindersDueToday(
      [
        { id: "today", itineraryId: "itin-1", kind: "Flight check-in", local: "2026-12-07T16:00", zone: "America/New_York", due: Date.parse("2026-12-07T21:00:00.000Z"), status: "scheduled" },
        { id: "later", itineraryId: "itin-1", kind: "Booking follow-up", local: "2026-12-08T09:30", zone: "America/New_York", due: Date.parse("2026-12-08T14:30:00.000Z"), status: "scheduled" },
        { id: "done", itineraryId: "itin-1", kind: "Hotel check-in", local: "2026-12-07T09:00", zone: "America/New_York", due: 0, status: "cancelled" },
      ],
      [itinerary()],
      NOW,
    );
    assert.deepEqual(due.map((row) => row.id), ["today"]);
    assert.equal(due[0]?.secondary, "Hale");
    assert.equal(remindersDueToday([], [], NOW).length, 0);
  });

  it("lists bookings newest first", () => {
    const rows = recentBookings(
      [
        itinerary({ id: "older", createdAt: "2026-11-21T12:00:00.000Z", passengers: "Berg" }),
        itinerary({ id: "newer", createdAt: "2026-12-02T12:00:00.000Z", passengers: "Hale" }),
      ],
      null,
    );
    assert.equal(rows[0]?.secondary, "Hale");
    assert.equal(rows[1]?.secondary, "Berg");
  });

  it("turns messages, failed reminders and missing connections into alerts", () => {
    assert.equal(messageAlert(0), null);
    assert.match(messageAlert(1)?.text ?? "", /One message/);
    assert.match(failedReminderAlert(2)?.text ?? "", /2 reminders failed/);
    assert.match(connectionAlert(["UPSTASH_REDIS_REST_URL", "DATABASE_URL"])?.text ?? "", /2 connections/);
    const alerts = homeAlerts({ waitingMessages: 0, failedReminders: 0, siteClosed: false, missingConnections: [] });
    assert.deepEqual(alerts, []);
  });

  it("does not call Duffel from the home page", () => {
    const home = readFileSync("app/admin/page.tsx", "utf8");
    const model = readFileSync("lib/admin-home.ts", "utf8");
    assert.doesNotMatch(home, /duffel/i);
    assert.doesNotMatch(model, /duffel/i);
  });
});
