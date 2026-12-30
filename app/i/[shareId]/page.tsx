import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { SAMPLE_TRIP_CODE } from "@/data/sample-itinerary";
import DocumentLang from "@/components/DocumentLang";
import { pageLang, SHARE_COPY, SUMMARY_LABELS } from "@/lib/page-lang";
import { COMMENT_SELECTOR_COPY, localizeCommentFlightRoute } from "@/lib/ui-i18n";
import RememberLang from "@/components/RememberLang";
import Footer from "@/components/Footer";
import TripComments from "@/components/TripComments";
import ItineraryFooter from "@/components/ItineraryFooter";
import Navbar from "@/components/Navbar";
import SharedItineraryActions from "@/components/SharedItineraryActions";
import SharedTripEditor from "@/components/SharedTripEditor";
import TripProgressStrip from "@/components/TripProgressStrip";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { LinkButton } from "@/components/ui/Button";
import Link from "next/link";

const HEBREW_BOOK = {
  hebrew: { book: "הזמנת טיסות ומלונות" } };
import { Icon } from "@/components/icons/Icon";
import { buildDays, emptyItinerary, flightArrivalDate, formatKm, travelerSummary } from "@/data/itinerary";
import { flightArrivalDayLabel, flightJourneyLabel, localizeFlightLabel, lodgingPlaceBesideName, staySchedule } from "@/lib/schedule-times";
import { accountCookieName, readSessionEmail, getSharedItineraryByShareId } from "@/lib/account-store";
import { noteShareOpened } from "@/lib/share-open-recorder";
import { sharedDisplayName, viewerIsOwner, withoutTravelerContact } from "@/lib/public-share-identity";
import { allCrossings } from "@/lib/border-store";
import { borderCostForLegs } from "@/lib/border-legs";
import { readAssumptions } from "@/lib/planner-settings-store";
import { getActivePromotions } from "@/lib/admin-content";
import { burialsForSlugs } from "@/lib/kever-search";

import { pageMetadata } from "@/lib/seo";
import { currentBrand } from "@/lib/site-brand";

// A share link is given to somebody, not found. Indexing it would put a
// stranger's trip — with their dates and their stops — into search results.
// Brand-aware: /i is one of the itineraries domain's own pages too.

function shareFlightText(text: string, lang: string) {
  const localized = localizeFlightLabel(text, lang === "es" || lang === "he" ? lang : "en");
  if (lang !== "es" && lang !== "he") return localized;
  return localized.replace(/\b(\d{1,2}):(\d{2})\s*(AM|PM)\b/g, (_, h, m, ap) => {
    let n = Number(h);
    if (ap === "PM" && n !== 12) n += 12;
    if (ap === "AM" && n === 12) n = 0;
    return String(n).padStart(2, "0") + ":" + m;
  });
}

export async function generateMetadata() {
  const itineraries = (await currentBrand()) === "itineraries";
  return pageMetadata({
    title: itineraries ? "A shared itinerary | White Glove Itineraries" : "A shared itinerary | White Glove Kosher Travel",
    description: "An itinerary shared with you.",
    path: "/i",
    noIndex: true,
  });
}

export const dynamic = "force-dynamic";

export default async function SharedItineraryPage({ params, searchParams }: { params: Promise<{ shareId: string }>; searchParams?: Promise<{ lang?: string }> }) {
  const lang = pageLang((await searchParams)?.lang);
  const copy = SHARE_COPY[lang];
  const { shareId } = await params;
  // The published Lake Como sample is not a stored share. Send its link to the sample page.
  if (shareId === SAMPLE_TRIP_CODE) redirect(lang === "es" || lang === "he" ? `/sample-itinerary?lang=${lang}` : "/sample-itinerary");
  const viewerEmail = readSessionEmail((await cookies()).get(accountCookieName())?.value);
  const shared = await getSharedItineraryByShareId(shareId, viewerEmail);

  if (!shared) {
    return (
      <main lang={lang} dir={lang === "he" ? "rtl" : "ltr"} className="min-h-screen bg-[var(--cream)]">
      <RememberLang /><DocumentLang lang={lang} dir={lang === "he" ? "rtl" : "ltr"} />
        <Navbar />
        <section className="mx-auto max-w-2xl px-5 py-20 sm:px-8">
          <EmptyState
            title={copy.unavailable}
            description={copy.unavailableDetail}
            action={<span lang={lang} dir={lang === "he" ? "rtl" : "ltr"} className="flex flex-wrap items-center gap-3"><Link href="/book" aria-label={lang === "he" ? HEBREW_BOOK.hebrew.book : lang === "es" ? "Reservar vuelos y hoteles" : "Book flights and hotels"} title={lang === "he" ? HEBREW_BOOK.hebrew.book : lang === "es" ? "Reservar vuelos y hoteles" : "Book flights and hotels"} className="inline-grid size-12 place-items-center rounded-full bg-[var(--navy)] text-white"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 16l20-6-3-3-6 1-5-5-2 1 3 6-5 2-2-2-2 1z" /></svg></Link><LinkButton href="/">{copy.back}</LinkButton></span>}
          />
        </section>
        <Footer />
      </main>
    );
  }

  const isOwner = viewerIsOwner(viewerEmail, shared.ownerEmail);
  // Signed-out visitors and anyone but the owner never receive traveler emails or phones.
  const itin = isOwner ? { ...emptyItinerary(), ...shared.itinerary } : withoutTravelerContact({ ...emptyItinerary(), ...shared.itinerary });
  const userAgent = (await headers()).get("user-agent") || "";
  const device = /Mobi|Android/i.test(userAgent) ? "mobile" : "desktop";
  // Record the open in parallel with the planner reads and footer promotions
  // so the share page pays one round trip instead of several.
  const [, crossings, assume, footerPromotions] = await Promise.all([
    noteShareOpened(shareId, shared.ownerEmail),
    allCrossings(),
    readAssumptions(),
    getActivePromotions("itinerary-footer", `/i/${shareId}`, device),
  ]);
  const borderCost = borderCostForLegs(crossings, new Date().toISOString().slice(0, 10), assume.borderAllowanceMins);
  const days = itin.startDate && itin.endDate ? buildDays(itin, borderCost, assume) : [];
  // Never fall back to the owner's account email: signed-out visitors see this name.
  const sharedByName = sharedDisplayName(shared.ownerName);

  // The same short list the printed cover carries.
  const summary = [
    { label: copy.sharedBy, value: sharedByName },
    itin.startDate && itin.endDate ? { label: SUMMARY_LABELS[lang].when, value: `${itin.startDate} → ${itin.endDate}` } : null,
    days.length ? { label: SUMMARY_LABELS[lang].days, value: String(days.length) } : null,
    travelerSummary(itin, lang) ? { label: SUMMARY_LABELS[lang].traveling, value: travelerSummary(itin, lang) } : null,
    itin.flights.length ? { label: SUMMARY_LABELS[lang].flights, value: String(itin.flights.length) } : null,
    itin.activities.length ? { label: SUMMARY_LABELS[lang].stops, value: String(itin.activities.length) } : null,
  ].filter(Boolean) as Array<{ label: string; value: string }>;

  // Read straight from the data here — this page renders on the server, so it
  // needs no round trip the way the planner does.
  const burials = burialsForSlugs(itin.activities.map((a) => a.keverSlug ?? ""));

  // What a note can be attached to, by the name a person would recognize. Only
  // what is still on the trip: a note about a deleted stop is kept and says so
  // rather than being filed under something that is not there.
  const selCopy = COMMENT_SELECTOR_COPY[lang];
  const commentTargets = [
    ...itin.flights.map((f) => ({ id: f.id, label: localizeCommentFlightRoute(f.from, f.to, lang) })),
    ...itin.lodging.filter((l) => l.name?.trim()).map((l) => ({ id: l.id, label: selCopy.lodgingPrefix + l.name })),
    ...itin.activities.filter((a) => a.name?.trim()).map((a) => ({ id: a.id, label: selCopy.activityPrefix + a.name })),
  ];

  return (
    <main lang={lang} dir={lang === "he" ? "rtl" : "ltr"} className="min-h-screen bg-[var(--cream)]">
      <RememberLang /><DocumentLang lang={lang} dir={lang === "he" ? "rtl" : "ltr"} />
      <Navbar />
      <section className="mx-auto max-w-3xl px-5 py-10 sm:px-8">
        <Card className="p-6 sm:p-8">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--gold-ink)]">{copy.shared}</p>
          <h1 className="mt-2 font-[family-name:var(--font-display)] text-2xl leading-tight text-[var(--navy)] sm:text-3xl">
            {itin.title || "A trip"}
          </h1>

          {/* The summary as a short list rather than a paragraph of headline
              type. It is the same handful of facts the printed cover carries,
              said the same way. */}
          <dl className="mt-4 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
            {summary.map((item) => (
              <div key={item.label} className="flex flex-wrap items-baseline gap-x-2 border-b border-[var(--gold-light)] pb-1.5">
                <dt className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--gold-ink)]">{item.label}</dt>
                <dd className="text-sm text-stone-600">{item.value}</dd>
              </div>
            ))}
          </dl>

          <SharedItineraryActions itinerary={itin} shareId={shareId} lang={lang} dir={lang === "he" ? "rtl" : "ltr"} />
        </Card>

        {/* HOW LONG UNTIL IT, THEN HOW FAR INTO IT — the same strip the owner
            sees on their own trip.
 
            This page was the one most likely to be read by the person actually
            traveling: it is what gets sent, and the link is what somebody
            opens on the third morning in Kraków. It said the same thing that
            morning as it did four months earlier.

            NO DOCUMENTS PASSED, and not merely because there are none to pass.
            A shared trip is served through withoutAttachments (lib/account-store.ts),
            so a boarding pass never reaches this page at all — the person
            holding the link is not told one exists. Leaving the prop off keeps
            that true here rather than relying on the array happening to be
            empty, and no tripId is passed either: rating how White Glove did
            belongs to whoever's trip it is, not to everyone they sent it to. */}
        {days.length > 0 && (
          <div className="mt-6">
            <TripProgressStrip startDate={itin.startDate} endDate={itin.endDate} days={days} />
          </div>
        )}

        {/* "Can edit" was offered on the sharing screen, honored by the
            server, and reachable from nowhere — somebody granted it was told
            they could change the trip and handed the same read-only page a
            viewer gets. This is the panel that was missing. It renders nothing
            unless the server says this person may edit; it never assumes it
            from anything the browser holds. */}
        <SharedTripEditor shareId={shareId} ownerName={sharedByName} />

        {/* The empty state carries main's fuller copy — it names who shared the
            trip and offers a way back — through this branch's shared primitive. */}
        {days.length === 0 ? (
          <div className="mt-8">
            <EmptyState
              title="No dates yet"
              description={`This trip doesn't have dates and stops yet — check back once ${sharedByName} has added them.`}
              action={<LinkButton href="/">{copy.back}</LinkButton>}
            />
          </div>
        ) : (
          <div className="mt-6 space-y-5">
            {days.map((day) => (
              <Card key={day.date} as="article" className="p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--gold-light)] pb-2">
                  <h2 className="font-[family-name:var(--font-display)] text-2xl text-[var(--navy)]">Day {day.index + 1}</h2>
                  <p className="text-sm font-semibold text-stone-500">{day.label}</p>
                </div>
                <div className="mt-3 space-y-2 text-sm">
                  {day.flightsArriving.filter((f) => !day.flightsDeparting.some((d) => d.id === f.id)).map((f) => (
                    <p key={`a${f.id}`} className="flex items-start gap-1.5 text-[var(--navy)]">
                      <Icon name="plane" className="mt-0.5 h-4 w-4 shrink-0" />
                      <span className="whitespace-pre-line">{shareFlightText(flightArrivalDate(f) !== f.date ? flightArrivalDayLabel(f) : flightJourneyLabel(f), lang)}</span>
                    </p>
                  ))}
                  {day.activities.map((a) => (
                    <div key={a.id} className="border-t border-[var(--gold-light)] pt-2 first:border-t-0 first:pt-0">
                      {a.distanceFromPrev !== null && <p className="text-[11px] uppercase tracking-wide text-stone-400">↓ {formatKm(a.distanceFromPrev)} from previous stop</p>}
                      <p className="text-base"><strong className="text-[var(--navy)]">{a.startTime ? <><bdi dir="ltr">{a.startTime}</bdi>{" · "}</> : null}<bdi>{a.name}</bdi></strong>{a.yiddishName ? <span className="text-stone-500"> · {a.yiddishName}</span> : null}</p>
                      {a.address ? <p className="text-stone-600">{a.address}</p> : null}
                      {a.keverSlug && burials[a.keverSlug]?.length ? (
                        <p className="text-stone-700"><span className="font-semibold text-[var(--gold-ink)]">Buried here: </span>{burials[a.keverSlug].join(" · ")}</p>
                      ) : null}
                      {a.phone ? (
                        <p className="flex items-center gap-1.5 text-stone-500">
                          <Icon name="phone" className="h-4 w-4 shrink-0" />
                          {a.phone}
                        </p>
                      ) : null}
                      {a.href ? <p><a href={a.href} className="font-semibold text-[var(--navy)] underline decoration-[var(--gold)] underline-offset-2" target="_blank" rel="noreferrer">Details →</a></p> : null}
                      {a.notes ? <p className="text-stone-500">{a.notes}</p> : null}
                    </div>
                  ))}
                  {itin.lodging.filter((stay) => stay.checkOut === day.date && stay.type !== "overnight-transit").map((stay) => (
                    <p key={`out${stay.id}`} className="flex items-start gap-1.5 text-[var(--navy)]">
                      <Icon name="bed" className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>Check out · {stay.name}</span>
                    </p>
                  ))}
                  {day.flightsDeparting.map((f) => (
                    <p key={`d${f.id}`} className="flex items-start gap-1.5 text-[var(--navy)]">
                      <Icon name="plane" className="mt-0.5 h-4 w-4 shrink-0" />
                      <span className="whitespace-pre-line">{shareFlightText(flightJourneyLabel(f), lang)}</span>
                    </p>
                  ))}
                  <p className="flex items-start gap-1.5 pt-1 text-stone-600">
                    <Icon name="bed" className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{day.lodging ? (day.lodging.type === "overnight-transit" ? `Overnight ${day.lodging.name || "bus/flight"}` : <>{staySchedule(day.lodging).stayingTonight}{(() => { const place = lodgingPlaceBesideName(staySchedule(day.lodging).stayingTonight.replace(/^Staying tonight:\s*/, ""), day.lodging.address); return place ? ` — ${place}` : ""; })()}{" · "}{staySchedule(day.lodging).checkInLabel}</>) : "— to be arranged —"}{day.lodging?.phone ? ` · ${day.lodging.phone}` : ""}</span>
                  </p>
                </div>
              </Card>
            ))}
          </div>
        )}

        {/* The traveler's own notes travel with the trip, which is what the
            planner tells them when they write them. */}
        {itin.notes?.trim() && (
          <Card className="mt-8 p-5 sm:p-6">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--gold-ink)]">Notes</p>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-stone-700">{itin.notes.trim()}</p>
          </Card>
        )}

        {/* Notes from the people this was shared with. Reading and writing are
            both checked on the server against the owner's record — this only
            decides what to draw. Signed-out visitors see nothing at all. */}
        <TripComments
          shareId={shareId}
          viewerIsOwner={isOwner}
          now={new Date().toISOString()}
          liveIds={commentTargets.map((t) => t.id)}
          labels={Object.fromEntries(commentTargets.map((t) => [t.id, t.label]))}
        />


        <p className="mt-8 text-center text-xs text-stone-400">Details are traveler-provided and gathered from public sources — please confirm bookings and access before you travel.</p>

        <ItineraryFooter promotion={footerPromotions[0] ?? null} />
      </section>
      <Footer />
    </main>
  );
}
