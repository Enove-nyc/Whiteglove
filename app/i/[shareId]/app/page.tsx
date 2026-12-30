import { withKeptLang } from "@/lib/keep-trip-lang";
import { familyChatMember } from "@/lib/trip-group-identity";
import { sharedTripPictures, tripPictureUrls } from "@/lib/attachments";
import { hideCompanionWallet, walletHiddenFor } from "@/lib/trip-sharing";
import { noteShareOpened } from "@/lib/share-open-recorder";
import { travelerCodesEnabled, webTravelers } from "@/lib/traveler-identity";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getCurrentAccountSummary, accountCookieName } from "@/lib/account-store";
import CompanionApp from "@/components/companion/CompanionApp";
import ClientCodeMemory from "@/components/companion/ClientCodeMemory";
import SampleTripExit from "@/components/companion/SampleTripExit";
import { getSharedItineraryByShareId, getShareKind, getTripAlerts } from "@/lib/account-store";
import { emptyItinerary } from "@/data/itinerary";
import { SAMPLE_ITINERARY, SAMPLE_TRIP_CODE } from "@/data/sample-itinerary";
import { buildCompanionFromItinerary } from "@/lib/companion-build";
import { pageMetadata } from "@/lib/seo";
import { tripTimeZone } from "@/lib/trip-timezone";
import { currentBrand } from "@/lib/site-brand";

export async function generateMetadata() {
  const brand = await currentBrand();
  return pageMetadata({ title: brand === "itineraries" ? "Your trip — White Glove Itineraries" : "Your trip — White Glove Kosher Travel", description: "Your itinerary, personal travel wallet and trip group chat.", path: "/i", noIndex: true });
}
export const dynamic = "force-dynamic";

// A code is already a read credential for this exact shared itinerary.
// Viewing that itinerary in its companion needs no advisor or subscription.
export default async function SharedAppPage({ params, searchParams }: { params: Promise<{ shareId: string }>; searchParams: Promise<{ screen?: string; lang?: string }> }) {
  const { shareId } = await params;
  if (shareId === SAMPLE_TRIP_CODE) { const { lang: sampleLang } = await searchParams; return sampleApp(sampleLang === "he" || sampleLang === "es" ? sampleLang : "en"); }
  const { lang: doorLang } = await searchParams;
  const viewer = await getCurrentAccountSummary((await cookies()).get(accountCookieName())?.value);
  const accountSignedIn = Boolean(viewer);
  const shared = await getSharedItineraryByShareId(shareId, viewer?.email);
  const codesOn = travelerCodesEnabled();
  if (!shared) {
    if (!viewer && await getShareKind(shareId) === "self") redirect(codesOn ? withKeptLang(`/i/${encodeURIComponent(shareId)}/who`, doorLang) : `/login?next=${encodeURIComponent(withKeptLang(`/i/${shareId}/app`, doorLang))}`);
    redirect(withKeptLang(`/t/${encodeURIComponent(shareId)}/app`, doorLang));
  }
  const organizer = Boolean(viewer && shared.tripId && shared.ownerEmail === viewer.email);
  // Someone who already entered their personal code in this browser goes to
  // their own door (their own chat identity, wallet and payments).
  if (codesOn && !organizer && shared.tripId) {
    const mine = (await webTravelers(await cookies()).catch(() => [])).find((t) => t.ownerEmail === shared.ownerEmail && t.tripId === shared.tripId && t.travelerShareId);
    if (mine) redirect(withKeptLang(`/t/${encodeURIComponent(mine.travelerShareId!)}/app`, doorLang));
  }
  const { screen, lang } = await searchParams;
  const callLang = lang === "he" || lang === "es" ? lang : "en";
  await noteShareOpened(shareId, shared.ownerEmail);
  const itinerary = { ...emptyItinerary(), ...shared.itinerary };
  const timeZone = tripTimeZone(itinerary);
  const trip = await buildCompanionFromItinerary(itinerary, {
    today: new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()),
    kosher: (await currentBrand()) === "kosher",
  });
  if (!trip) redirect(withKeptLang(`/i/${encodeURIComponent(shareId)}`, doorLang));
  if (shared.tripId) trip.liveAlerts = await getTripAlerts(shared.ownerEmail, shared.tripId).catch(() => []);
  const walletHidden = !organizer && shared.tripId && viewer?.email
    ? await walletHiddenFor(shared.ownerEmail, shared.tripId, { email: viewer.email }).catch(() => false)
    : false;
  if (walletHidden) Object.assign(trip, hideCompanionWallet(trip));
  return <main>
    <ClientCodeMemory path={`/i/${shareId}/app`} />
    <CompanionApp hideWallet={walletHidden} callLang={callLang} trip={trip} accountSignedIn={accountSignedIn} travelerGroupCode={shareId} familyChatAccess={organizer ? "account" : "invite-required"} whoHref={codesOn && !organizer && shared.tripId ? withKeptLang(`/i/${encodeURIComponent(shareId)}/who`, doorLang) : undefined} familyMemberId={organizer && viewer && shared.tripId ? familyChatMember(shared.ownerEmail, shared.tripId, viewer.email, viewer.name ?? "Trip organizer").id : undefined} initialScreen={screen === "messages" && organizer ? "messages" : undefined} travelerName={organizer ? viewer?.name : undefined} tripTimeZone={timeZone} syncedAt={new Date().toISOString()} pictures={tripPictureUrls(sharedTripPictures(shared.itinerary), shareId)} personalWalletKey={walletHidden ? undefined : `trip:${shareId}`} calendarHref={`/i/${encodeURIComponent(shareId)}/calendar`} />
  </main>;
}

async function sampleApp(callLang: "en" | "he" | "es" = "en") {
  const brand = await currentBrand();
  const trip = await buildCompanionFromItinerary(SAMPLE_ITINERARY, {
    today: SAMPLE_ITINERARY.startDate,
    tripName: SAMPLE_ITINERARY.title,
    kosher: brand !== "itineraries",
  }).catch(() => null);
  if (!trip) redirect("/sample-itinerary");
  const outbound = trip.walletGroups.flatMap((group) => group.rows).find((row) => row.id === "sample-out");
  if (outbound) outbound.attachments = [{
    id: "lake-como-demo-pass",
    kind: "boarding-pass",
    name: "Sample boarding pass",
    bytes: 0,
    contentType: "image/svg+xml",
    addedAt: "2026-01-01T00:00:00Z",
    sampleUrl: "/samples/lake-como-boarding-pass.svg",
  }];

  const topNotice = (
    <div key="sample-notice" className="shrink-0 border-b border-[var(--gold)]/30 bg-[var(--cream)] px-5 py-2.5 sm:px-8">
      <p className="mx-auto max-w-5xl text-xs leading-5 text-stone-700">
        <span className="font-bold uppercase tracking-[0.14em] text-[var(--gold-ink)]">Sample</span> — a made-up
        trip, for seeing how the app works. Nothing here is booked.
      </p>
    </div>
  );

  return (
    <main>
      <SampleTripExit lang={callLang} />
      <CompanionApp callLang={callLang} trip={trip} travelerPreview topNotice={topNotice} calendarHref={`/i/${SAMPLE_TRIP_CODE}/calendar`} />
    </main>
  );
}
