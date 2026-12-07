import { NextRequest, NextResponse } from "next/server";
import { runTravelerDepartureReminders } from "@/lib/account-store";
import { runBookingReminders } from "@/lib/booking-reminder-store";
import { runFlightStatusSweep } from "@/lib/cron-tasks";
import { readBudgetConfig, readBudgetUsage, upstashKv } from "@/lib/aerodatabox-budget";

export const dynamic = "force-dynamic";
// Fans out across every followed trip; give it room past the default budget.
export const maxDuration = 60;

/**
 * A manual or external kick for the background flight sweep — the same work the
 * in-process scheduler (lib/cron-scheduler.ts) runs on a timer, exposed as an
 * endpoint for a one-off run or an outside scheduler.
 *
 * Authenticated by `CRON_SECRET`, the same fail-closed rule the billing webhook
 * follows: not configured means refused. The scheduler itself does NOT come
 * through here — it calls runFlightStatusSweep directly — so a missing secret
 * only disables this manual door, never the timer.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("[cron] flight-status endpoint hit but CRON_SECRET is not set.");
    return NextResponse.json({ error: "Not configured." }, { status: 500 });
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Not authorized." }, { status: 401 });
  }

  const env = process.env as Record<string, string | undefined>;
  const [result, bookingReminders, travelerReminders, flightBudget] = await Promise.all([
    runFlightStatusSweep(),
    runBookingReminders().catch(() => {
      console.error("[cron] Could not process booking email reminders.");
      return null;
    }),
    runTravelerDepartureReminders().catch((error) => {
      console.error("[cron] Could not process family trip reminders.", error instanceof Error ? error.message : "Unknown error");
      return 0;
    }),
    // Read alongside the sweep, so it may lag one sweep behind. Counts only; no secrets.
    readBudgetUsage(upstashKv(env), readBudgetConfig(env), Date.now()),
  ]);
  return NextResponse.json({ ok: true, ...result, travelerReminders, bookingReminders, flightBudget });
}
