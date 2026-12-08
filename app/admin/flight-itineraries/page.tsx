import Link from "next/link";
import AdminNavLink from "@/components/AdminNavLink";
import BookingOperations from "@/components/BookingOperations";
import { listBookingDetails, listBookingReminders } from "@/lib/booking-reminder-store";
import CopyLinkButton from "@/components/CopyLinkButton";
import FlightItineraryBuilder from "@/components/FlightItineraryBuilder";
import FlightItineraryRemoveButton from "@/components/FlightItineraryRemoveButton";
import { CANONICAL_ORIGIN } from "@/lib/canonical-origin";
import { flightItineraryLabel, formatFlightDate, splitByDirection } from "@/lib/flight-itinerary";
import { flightItineraryStoreAvailable, listFlightItineraries } from "@/lib/flight-itinerary-store";
import { PageHeader } from "@/components/ui/PageHeader";

export const dynamic = "force-dynamic";

export default async function AdminFlightItinerariesPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; new?: string }>;
}) {
  const params = await searchParams;
  const bookingsView = params.view === "bookings";
  const showNewBooking = bookingsView && params.new === "1";
  const [itineraries, storeReady, reminders, details] = await Promise.all([
    listFlightItineraries(),
    Promise.resolve(flightItineraryStoreAvailable()),
    listBookingReminders().catch(() => null),
    listBookingDetails().catch(() => null),
  ]);
  const records = [...itineraries].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const newBookingHref = "/admin/flight-itineraries?view=bookings&new=1";

  return (
    <>
      <header>
        <PageHeader
          eyebrow="White Glove admin"
          title={bookingsView ? "Bookings" : "Itineraries"}
          description={
            bookingsView
              ? "Booking notes and reminders live on the same records as the itinerary."
              : "Save a flight itinerary and send the client a link."
          }
          action={
            bookingsView && !showNewBooking ? (
              <AdminNavLink
                href={newBookingHref}
                className="inline-flex min-h-11 items-center rounded-md border border-[var(--navy)] bg-[var(--navy)] px-4 text-xs font-bold uppercase tracking-[0.12em] text-white"
              >
                New booking
              </AdminNavLink>
            ) : bookingsView ? (
              <AdminNavLink href="/admin/flight-itineraries?view=bookings" className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--navy)] underline decoration-[var(--gold)] underline-offset-4">
                All bookings
              </AdminNavLink>
            ) : null
          }
        />
      </header>

      {(!bookingsView || showNewBooking) && (
        <section className="mt-10" id={showNewBooking ? "new-booking" : undefined}>
          <h2 className="font-[family-name:var(--font-display)] text-2xl text-[var(--navy)]">{bookingsView ? "New booking" : "New itinerary"}</h2>
          <FlightItineraryBuilder storeReady={storeReady} />
        </section>
      )}

      {!showNewBooking && (
      <section id="booking-reminders" className="mt-14 scroll-mt-24">
        <h2 className="font-[family-name:var(--font-display)] text-2xl text-[var(--navy)]">
          {bookingsView ? "Bookings" : "Saved"} {records.length ? `(${records.length})` : ""}
        </h2>
        {records.length === 0 ? (
          <div className="mt-3 max-w-xl">
            <p className="text-sm leading-6 text-stone-600">
              {bookingsView ? "No bookings recorded yet." : "Nothing saved yet. The itineraries you build appear here, each with a link to send."}
            </p>
            {bookingsView && (
              <AdminNavLink
                href={newBookingHref}
                className="mt-4 inline-flex min-h-11 items-center rounded-md border border-[var(--navy)] bg-[var(--navy)] px-4 text-xs font-bold uppercase tracking-[0.12em] text-white"
              >
                New booking
              </AdminNavLink>
            )}
          </div>
        ) : (
          <ul className="mt-5 grid gap-4">
            {records.map((itinerary) => {
              const url = `${CANONICAL_ORIGIN}/f/${itinerary.shareId}`;
              const { outbound, returning } = splitByDirection(itinerary.legs);
              const first = outbound[0] ?? itinerary.legs[0];
              const destination = outbound[outbound.length - 1] ?? first;
              return (
                <li
                  key={itinerary.id}
                  id={`itinerary-${itinerary.id}`}
                  className="scroll-mt-24 rounded-xl border border-[var(--gold-light)] bg-[#FAF8F3] p-5 shadow-[0_1px_2px_rgba(23,45,82,.04)]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-[family-name:var(--font-display)] text-xl leading-tight text-[var(--navy)]">
                        {flightItineraryLabel(itinerary)}
                      </p>
                      <p className="mt-1 text-sm text-stone-600">
                        {itinerary.legs.length} {itinerary.legs.length === 1 ? "flight" : "flights"}
                        {returning.length ? " · round trip" : null}
                        {first ? (
                          <>
                            {" · "}
                            {first.from} → {destination.to}
                          </>
                        ) : null}
                        {first?.departDate ? <> · {formatFlightDate(first.departDate)}</> : null}
                      </p>
                    </div>
                    <FlightItineraryRemoveButton id={itinerary.id} />
                  </div>

                  <p className="mt-3 break-all rounded-md border border-[var(--gold-light)] bg-white px-3 py-2 text-xs text-stone-500">
                    {url}
                  </p>

                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <Link
                      href={`/f/${itinerary.shareId}`}
                      target="_blank"
                      className="inline-flex min-h-11 items-center rounded-md border border-[var(--navy)] bg-[var(--navy)] px-4 text-xs font-bold uppercase tracking-[0.12em] text-white transition hover:bg-[var(--gold)] hover:border-[var(--gold)]"
                    >
                      View / print
                    </Link>
                    <CopyLinkButton value={url} />
                  </div>
                  <details className="mt-4 border-t border-[var(--gold-light)] pt-3">
                    <summary className="cursor-pointer py-2 font-semibold text-[var(--navy)]">Edit flights and traveler details</summary>
                    <FlightItineraryBuilder storeReady={storeReady} initial={itinerary} />
                  </details>
                  {reminders && details ? <BookingOperations itineraryId={itinerary.id} details={details[itinerary.id]} reminders={reminders.filter(item => item.itineraryId === itinerary.id)} /> : <p className="mt-3 text-sm text-stone-600">Booking details and reminders are temporarily unavailable.</p>}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      )}
    </>
  );
}
