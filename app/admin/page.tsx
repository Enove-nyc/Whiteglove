import AdminNavLink from "@/components/AdminNavLink";
import AdminSignOut from "@/components/AdminSignOut";
import CancelReminderButton from "@/components/admin/CancelReminderButton";
import { PageHeader } from "@/components/ui/PageHeader";
import { currentAdmin } from "@/lib/admin-current";
import { describeAdmin } from "@/lib/admin-session";
import {
  homeAlerts,
  homeGreeting,
  recentBookings,
  remindersDueToday,
  upcomingDepartures,
  type HomeRow,
} from "@/lib/admin-home";
import { canOpen, describeAreas } from "@/lib/admin-permissions";
import { listBookingDetails, listBookingReminders } from "@/lib/booking-reminder-store";
import { readConnectionsProperly } from "@/lib/connections";
import { messagesAlert } from "@/lib/contact-messages";
import { listContactMessages } from "@/lib/contact-store";
import { listFlightItineraries } from "@/lib/flight-itinerary-store";
import { getDashboardStats } from "@/lib/site-analytics";

export const dynamic = "force-dynamic";

async function readOrNull<T>(label: string, read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    console.error(`[admin home] ${label} could not be read`, error);
    return null;
  }
}

function Quiet({ children }: { children: string }) {
  return <p className="rounded-xl border border-[var(--gold-light)] bg-[#FFFDFC] px-4 py-4 text-sm leading-6 text-stone-600">{children}</p>;
}

function Rows({ rows, status }: { rows: HomeRow[]; status?: boolean }) {
  return (
    <div className="overflow-hidden rounded-xl border border-[var(--gold-light)] bg-[#FFFDFC]">
      <ul className="divide-y divide-[var(--cream-deep)]">
        {rows.map((row) => (
          <li key={row.id} className="grid gap-1 px-4 py-3 sm:grid-cols-[7.5rem_1fr_1fr_auto] sm:items-center sm:gap-3">
            <span className="text-sm text-stone-600">{row.primary}</span>
            <AdminNavLink href={row.href} className="text-sm font-semibold text-[var(--navy)] underline decoration-[var(--gold)] underline-offset-4">
              {row.secondary}
            </AdminNavLink>
            <span className="text-sm text-stone-600">{row.tertiary}</span>
            {status && row.status ? (
              <span className="w-fit rounded-full bg-[var(--cream-deep)] px-2 py-0.5 text-xs font-semibold text-[var(--navy)]">{row.status}</span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default async function AdminHome() {
  const { identity: signedInAs, areas } = await currentAdmin();
  const now = new Date();
  const [itineraries, reminders, details, messages, stats] = await Promise.all([
    readOrNull("itineraries", () => listFlightItineraries()),
    readOrNull("reminders", () => listBookingReminders()),
    readOrNull("booking details", () => listBookingDetails()),
    readOrNull("messages", () => listContactMessages()),
    readOrNull("site", () => getDashboardStats()),
  ]);

  const essentialEnv = {
    UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
    UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
    DATABASE_URL: process.env.DATABASE_URL,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
  };
  const missingConnections = readConnectionsProperly(essentialEnv)
    .filter((reading) => reading.connection.weight === "essential" && !reading.ready)
    .map((reading) => reading.connection.vars[0] ?? "");

  const reminderRows = reminders ?? [];
  const itineraryRows = itineraries ?? [];
  const departures = itineraries === null ? [] : upcomingDepartures(itineraryRows, reminderRows, now);
  const due = reminders === null ? [] : remindersDueToday(reminderRows, itineraryRows, now);
  const bookings = itineraries === null ? [] : recentBookings(itineraryRows, details);
  const failed = reminders?.filter((item) => item.status === "failed").length ?? 0;
  const messageNews = messages ? messagesAlert(messages, now.toISOString()) : null;
  const alerts = [
    ...(messageNews ? [{ text: messageNews, href: "/admin/messages", label: "Open messages" }] : []),
    ...homeAlerts({
      waitingMessages: 0,
      failedReminders: failed,
      siteClosed: Boolean(stats?.siteLocked),
      missingConnections,
    }),
  ].filter((alert) => canOpen(areas, alert.href.split("#")[0]?.split("?")[0] ?? alert.href));

  return (
    <div className="pb-12">
      <header className="flex flex-wrap items-start justify-between gap-5">
        <PageHeader
          eyebrow="White Glove Itineraries"
          title={homeGreeting(now)}
          description="Departures, reminders, and bookings. The old directory stays under Archive."
        />
        <div className="text-right">
          <p className="mb-2 text-xs leading-5 text-stone-500">{describeAdmin(signedInAs)}</p>
          {areas ? <p className="mb-2 text-xs leading-5 text-stone-500">{describeAreas(areas)}</p> : null}
          <AdminSignOut />
        </div>
      </header>

      {alerts.length > 0 && (
        <section aria-label="Alerts" className="mt-6 space-y-3">
          {alerts.map((alert) => (
            <div key={alert.href + alert.text} className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm leading-6 text-amber-950">{alert.text}</p>
              <AdminNavLink href={alert.href} className="shrink-0 text-sm font-semibold text-amber-950 underline underline-offset-4">
                {alert.label}
              </AdminNavLink>
            </div>
          ))}
        </section>
      )}

      <section aria-labelledby="departures" className="mt-8">
        <h2 id="departures" className="mb-3 font-[family-name:var(--font-display)] text-2xl text-[var(--navy)]">
          Upcoming departures
        </h2>
        {itineraries === null ? (
          <Quiet>Upcoming departures could not be loaded.</Quiet>
        ) : departures.length === 0 ? (
          <Quiet>No departures coming up.</Quiet>
        ) : (
          <Rows rows={departures} status />
        )}
      </section>

      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="reminders">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 id="reminders" className="font-[family-name:var(--font-display)] text-2xl text-[var(--navy)]">
              Today&apos;s reminders
            </h2>
            <AdminNavLink href="/admin/flight-itineraries?view=bookings#booking-reminders" className="text-sm font-semibold text-[var(--navy)] underline decoration-[var(--gold)] underline-offset-4">
              All reminders
            </AdminNavLink>
          </div>
          {reminders === null ? (
            <Quiet>Today&apos;s reminders could not be loaded.</Quiet>
          ) : due.length === 0 ? (
            <Quiet>Nothing is scheduled for today.</Quiet>
          ) : (
            <div className="overflow-hidden rounded-xl border border-[var(--gold-light)] bg-[#FFFDFC]">
              <ul className="divide-y divide-[var(--cream-deep)]">
                {due.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                    <div>
                      <p className="text-sm font-semibold text-[var(--navy)]">{row.primary}</p>
                      <p className="text-sm text-stone-600">
                        {row.secondary} · {row.tertiary}
                      </p>
                    </div>
                    <CancelReminderButton id={row.cancelId} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section aria-labelledby="bookings">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 id="bookings" className="font-[family-name:var(--font-display)] text-2xl text-[var(--navy)]">
              Recent bookings
            </h2>
            <AdminNavLink href="/admin/flight-itineraries?view=bookings" className="text-sm font-semibold text-[var(--navy)] underline decoration-[var(--gold)] underline-offset-4">
              Open bookings
            </AdminNavLink>
          </div>
          {itineraries === null ? (
            <Quiet>Recent bookings could not be loaded.</Quiet>
          ) : bookings.length === 0 ? (
            <Quiet>No bookings recorded yet.</Quiet>
          ) : (
            <Rows rows={bookings} />
          )}
        </section>
      </div>

    </div>
  );
}
