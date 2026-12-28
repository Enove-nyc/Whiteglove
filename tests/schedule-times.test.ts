import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { activitySchedule, airportReminder, displayedActivityTime, flightJourneyLabel, flightArrivalDayLabel, flightSchedule, staySchedule } from "../lib/schedule-times";

describe("schedule time model", () => {
  it("keeps an entered 8:00 start when the route arrives at 9:00", () => {
    const schedule = activitySchedule({ startTime: "08:00", arrivalTime: "09:00", travelMinutesFromPrev: 40 });
    assert.equal(schedule.scheduledStart, "08:00");
    assert.equal(schedule.estimatedArrival, "09:00");
    assert.equal(schedule.isEstimate, false);
    assert.equal(schedule.conflict?.late, true);
    assert.equal(displayedActivityTime({ startTime: "08:00", arrivalTime: "09:00" }), "08:00");
  });

  it("does not treat a missing hotel check-in clock as a time", () => {
    const stay = staySchedule({ name: "Bellagio" }, "19:41");
    assert.equal(stay.checkInTime, null);
    assert.equal(stay.stayingTonight, "Staying tonight: Bellagio");
    assert.equal(stay.checkInLabel, "Check-in time not provided");
    assert.equal(stay.estimatedArrival, "19:41");
  });

  it("marks an overnight flight arrival on the next local day", () => {
    const flight = flightSchedule(
      { date: "2027-06-13", departTime: "18:30", arriveTime: "08:45" },
      { from: "America/New_York", to: "Europe/Rome" },
    );
    assert.equal(flight.start.date, "2027-06-13");
    assert.equal(flight.start.timeZone, "America/New_York");
    assert.equal(flight.end?.date, "2027-06-14");
    assert.equal(flight.end?.timeZone, "Europe/Rome");
    assert.equal(flight.end?.dayOffset, 1);
    assert.equal(flight.end?.nextDay, true);
  });

  it("says be at the airport when travel time was not entered, and leave by when it was", () => {
    const beAt = airportReminder({ departureDate: "2027-06-13", departureTime: "18:30" });
    assert.equal(beAt?.label, "be-at-airport");
    assert.equal(beAt?.beAtAirportBy, "15:30");
    assert.equal(beAt?.text, "Be at the airport by 3:30 PM");
    const leave = airportReminder({ departureDate: "2027-06-13", departureTime: "18:30", travelMinutes: 45 });
    assert.equal(leave?.label, "leave-by");
    assert.equal(leave?.leaveBy, "14:45");
    assert.equal(leave?.text, "Leave by 2:45 PM");
  });

  it("labels an overnight flight with each airport local date, zone, and next day", () => {
    const label = flightJourneyLabel({ date: "2027-06-13", departTime: "18:30", arriveTime: "08:45", from: "JFK", to: "MXP" });
    assert.match(label, /Departure 6:30 PM in New York on June 13/);
    assert.match(label, /Eastern Time/);
    assert.match(label, /Arrival 8:45 AM in Milan on June 14/);
    assert.match(label, /Central European Time/);
    assert.match(label, /next day/);
  });

  it("labels an overnight arrival day with only the arrival time and city", () => {
    const label = flightArrivalDayLabel({ date: "2027-06-13", departTime: "18:30", arriveTime: "08:45", from: "JFK", to: "MXP" });
    assert.equal(label, "Arrives 8:45 AM in Milan");
    assert.doesNotMatch(label, /Departs|Departure|next day/);
  });
});
