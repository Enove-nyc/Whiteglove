import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { flightCheckPlan } from "@/data/flight-check-schedule";

// The notification basics: a flight is re-read more often as it nears
// departure, the background cron is locked to Vercel, and a hand-sent advisor
// alert is the signed-in owner's alone.

describe("flightCheckPlan (replaces the old 3-hour / 20-minute cadence)", () => {
  // The full ladder and the budget are tested in tests/aerodatabox-budget.test.ts.
  const flight = { from: "JFK", to: "LHR", date: "2026-10-05", departTime: "19:00", arriveTime: "07:00", arriveDate: "2026-10-06" };
  const now = Date.parse("2026-10-05T12:00:00Z"); // 08:00 in New York, 11 hours before departure

  it("checks a flight leaving later today only on the sparse day ladder, not every twenty minutes", () => {
    const plan = flightCheckPlan(flight, undefined, now);
    assert.equal(plan.phase, "day");
    assert.equal(plan.intervalMs, 6 * 60 * 60 * 1000);
  });

  it("leaves a flight days out alone entirely", () => {
    assert.equal(flightCheckPlan({ ...flight, date: "2026-10-08" }, undefined, now).due, false);
  });

  it("places nothing on the ladder when the date cannot be read", () => {
    assert.equal(flightCheckPlan({ ...flight, date: "whenever" }, undefined, now).due, false);
  });
});

describe("the notification wiring keeps the same fences everything else does", () => {
  const CRON = readFileSync("app/api/cron/flight-status/route.ts", "utf8");
  const TASKS = readFileSync("lib/cron-tasks.ts", "utf8");
  const SCHED = readFileSync("lib/cron-scheduler.ts", "utf8");
  const INSTR = readFileSync("instrumentation.ts", "utf8");
  const SEND = readFileSync("app/api/account/alerts/send/route.ts", "utf8");

  it("the manual flight-check endpoint is locked behind the cron secret", () => {
    assert.match(CRON, /CRON_SECRET/);
    assert.match(CRON, /Not authorized/);
    // Refuses when the secret is not configured, rather than running open.
    assert.match(CRON, /Not configured/);
  });

  it("only checks trips someone is actually following", () => {
    assert.match(TASKS, /pushSubscriptions\?\.length/);
  });

  it("the scheduler runs in-process, only on the Node server and only in production", () => {
    assert.match(INSTR, /NEXT_RUNTIME.*nodejs/);
    assert.match(SCHED, /NODE_ENV.*production/);
    // Idempotent so a second register() call cannot start a second timer.
    assert.match(SCHED, /if \(started\) return/);
  });

  it("a hand-sent advisor alert is same-origin, signed-in, and Advisor-plan only", () => {
    assert.match(SEND, /sameOrigin/);
    assert.match(SEND, /Please log in first/);
    assert.match(SEND, /mayServeCompanionClients/);
    assert.ok(SEND.indexOf("sameOrigin") < SEND.indexOf("Please log in first"));
  });
});
