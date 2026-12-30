import { withKeptLang } from "@/lib/keep-trip-lang";
import { hideCompanionWallet, walletHiddenFor } from "@/lib/trip-sharing";
import Link from "next/link";
import { familyChatMember } from "@/lib/trip-group-identity";
import { tripPictureUrls } from "@/lib/attachments";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import CompanionApp from "@/components/companion/CompanionApp";
import ClientCodeMemory from "@/components/companion/ClientCodeMemory";
import { getPlan } from "@/lib/account-plan-store";
import { mayServeCompanionClients } from "@/lib/account-limits";
import { accountCookieName, getCurrentAccountSummary, checkTripFlightStatus, getSharedTraveler, getTripAlerts } from "@/lib/account-store";
import { noteShareOpened } from "@/lib/share-open-recorder";
import { grantOf, travelerCodesEnabled, webTravelerForDoor } from "@/lib/traveler-identity";
import { emptyItinerary, redactForTraveler, travelerUnitKey } from "@/data/itinerary";
import { buildCompanionFromItinerary } from "@/lib/companion-build";
import { readBrand } from "@/lib/business-brand-store";
import { getAppPrefs } from "@/lib/app-prefs-store";
import { paymentForUnit } from "@/lib/companion-payment";
import { pageMetadata } from "@/lib/seo";
import { tripTimeZone } from "@/lib/trip-timezone";
import { currentBrand } from "@/lib/site-brand";

// One traveler's own link, not found. It carries their family's dates and
// stops; it does not belong in a search result.
/**
 * The site's own brand in the tab, chosen from the host.
 *
 * A static title naming neither brand fell back to Kosher Travel, and this is
 * the page a client opens from the link their adviser sent — the tab, the
 * bookmark and the preview card all said the wrong product. Not the adviser's
 * own brand even when they have one: the trip behind this link is not open to
 * whoever is looking at the tab.
 */
export async function generateMetadata() {
  const brand = await currentBrand();
  return { ...pageMetadata({
    title: brand === "itineraries" ? "Your trip — White Glove Itineraries" : "Your trip",
    description: "The trip in your pocket — a day at a time, with a travel wallet kept for when there is no signal.",
    path: "/t",
    noIndex: true,
  }), referrer: "no-referrer" as const };
}

export const dynamic = "force-dynamic";

/**
 * A trip, opened through ONE TRAVELER'S OWN LINK rather than the one
 * trip-wide link — for a family or group trip where each person (or each
 * family, sharing a `family` label) is handed their own door in. Mirrors
 * app/i/[shareId]/app/page.tsx exactly, with one difference: the itinerary is
 * passed through redactForTraveler (data/itinerary.ts) first, so this
 * traveler's notes stay, and every other traveler's notes,
 * email and phone are stripped before the trip is even built. Attachments
 * are already stripped for every client link, traveler-scoped or not — see
 * getSharedTraveler in lib/account-store.ts.
 *
 * The chat thread is the trip's own — shared with every traveler on it and
 * the advisor, the same one link opens — a traveler-scoped link changes what
 * is SEEN, not who the conversation is with.
 */
export default async function TravelerAppPage({ params, searchParams }: { params: Promise<{ shareId: string }>; searchParams: Promise<{ screen?: string; lang?: string }> }) {
  const { shareId } = await params;
  // A dead or downgraded traveler link (revoked, dates removed, or the trip lost its days) must not dump the family on the
  // marketing homepage with no way back in. Send them to /app, which shows a
  // "have a code?" field they can retry from — the same recovery /i uses.
  const { screen, lang } = await searchParams;
  const callLang = lang === "he" || lang === "es" ? lang : "en";
  const jar = await cookies();
  const viewer = await getCurrentAccountSummary(jar.get(accountCookieName())?.value);
  // With personal codes on, the traveler who entered their code in this
  // browser holds this door's cookie: full access, no account needed.
  const codesOn = travelerCodesEnabled();
  const codeHolder = codesOn ? await webTravelerForDoor(jar, shareId).catch(() => null) : null;
  const viewerShared = await getSharedTraveler(shareId, viewer?.email);
  const shared = viewerShared ?? (codeHolder ? await getSharedTraveler(shareId, null, grantOf(codeHolder)) : null);
  const byCode = !viewerShared && Boolean(shared);
  if (!shared) {
    if (!viewer && codesOn) redirect(withKeptLang(`/t/${encodeURIComponent(shareId)}/who`, lang));
    if (!viewer) redirect(`/login?next=${encodeURIComponent(`/t/${encodeURIComponent(shareId)}/app${screen === "messages" || screen === "alerts" ? `?screen=${screen}` : ""}`)}`);
    return <main className="mx-auto max-w-lg p-6"><ClientCodeMemory path={null} /><h1 className="text-xl font-semibold">Trip invite unavailable</h1><p className="mt-2">This invite may have been revoked or issued to a different account. Ask the person who invited you for access.</p><Link href="/app?enter=1" className="mt-6 flex min-h-12 items-center justify-center rounded-xl bg-[#2E211A] font-semibold text-white">Return to trips</Link></main>;
  }
  const organizer = shared.privateInvite && viewer?.email === shared.ownerEmail;

  // A traveler's own door is its own link with its own status, so it is this
  // token that is recorded, not the trip-wide one.
  await noteShareOpened(shareId, shared.ownerEmail);

  const hasClientFeatures = shared.privateInvite || mayServeCompanionClients(await getPlan(shared.ownerEmail));

  const label = shared.traveler.family?.trim() || shared.traveler.name;
  const [brand, prefs, payment] = await Promise.all([
    shared.privateInvite ? null : readBrand(shared.ownerEmail).catch(() => null),
    getAppPrefs(shared.ownerEmail).catch(() => ({ kosherFeatures: false })),
    shared.privateInvite || !hasClientFeatures ? undefined : paymentForUnit(shared.ownerEmail, shared.tripId, travelerUnitKey(shared.traveler), label, shareId).catch(() => undefined),
  ]);
  const redacted = redactForTraveler({ ...emptyItinerary(), ...shared.itinerary }, shared.traveler.id, { individual: true });
  const timeZone = tripTimeZone(redacted);
  const trip = await buildCompanionFromItinerary(redacted, {
    today: new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()),
    advisorName: shared.privateInvite ? undefined : shared.advisor || (brand?.enabled ? brand.name : undefined) || shared.ownerName,
    client: label,
    kosher: prefs.kosherFeatures,
  });
  if (!trip) redirect("/app");
  // hideWallet: a guest the owner hid the wallet from gets no wallet and no documents. The owner always sees everything.
  const walletHidden = !organizer && viewer?.email !== shared.ownerEmail && shared.tripId
    ? await walletHiddenFor(shared.ownerEmail, shared.tripId, {
        participantId: codeHolder?.participantId ?? null,
        // The door belongs to this traveler, so a hidden guest stays hidden
        // whether they arrived by the door cookie or by signing in.
        travelerId: shared.traveler.id,
        email: byCode ? codeHolder?.accountEmail ?? viewer?.email ?? null : viewer?.email ?? codeHolder?.accountEmail ?? null,
      }).catch(() => false)
    : false;
  if (walletHidden) Object.assign(trip, hideCompanionWallet(trip));
  if (shared.privateInvite) trip.homeTitle = redacted.title || "Your trip";
  if (payment) trip.payment = payment;
  if (!shared.privateInvite) await checkTripFlightStatus(shared.ownerEmail, shared.tripId).catch(() => []);
  trip.liveAlerts = shared.privateInvite
    ? shared.alerts.map((alert) => {
        if (!alert.targets?.length) return alert;
        const visible = { flight: redacted.flights, lodging: redacted.lodging, activity: redacted.activities };
        const targets = alert.targets.filter(({ kind, id }) => visible[kind]?.some((item) => item.id === id));
        return targets.length === alert.targets.length ? alert : { ...alert, targets, note: "The organizer published changes to the trip." };
      })
    : await getTripAlerts(shared.ownerEmail, shared.tripId).catch(() => []);

  // THIS traveler's own token, never shared.internalChatKey — that field is
  // the trip's whole, unredacted share token and must never reach a browser.
  // The chat route resolves this token to the same shared thread server-side
  // (resolveCompanionShare in lib/account-store.ts).
  const chat = {
    shareId,
    privateInvite: shared.privateInvite,
    side: organizer ? "advisor" as const : "client" as const,
    advisorName: organizer ? shared.traveler.name : trip.contactName ?? "your organizer",
  };

  const assigned=shared.privateInvite&&!organizer&&shared.hasDetailsRequest;
  return (
    <main>
      {!organizer && <ClientCodeMemory path={`/t/${shareId}/app`} />}
      <CompanionApp hideWallet={walletHidden} callLang={callLang} trip={trip} accountSignedIn={Boolean(viewer)} chat={hasClientFeatures ? chat : undefined} personalWalletKey={organizer || walletHidden ? undefined : shared.walletKey} calendarHref={`/t/${encodeURIComponent(shareId)}/calendar`} travelerGroupCode={shared.internalChatKey ? shareId : undefined} pictures={tripPictureUrls(shared.pictures, shareId)} travelerInvite={shared.privateInvite} familyChatAccess={shared.privateInvite ? "account" : "invite-required"} coOrganizerEditHref={shared.privateInvite&&shared.traveler.participantRole==="co-organizer" ? `/t/${encodeURIComponent(shareId)}/edit`:undefined} detailsHref={assigned ? `/form/${encodeURIComponent(shareId)}`:undefined} identityShare={byCode ? shareId : undefined} familyMemberId={byCode && codeHolder ? codeHolder.participantId : shared.privateInvite && viewer ? familyChatMember(shared.ownerEmail, shared.tripId, viewer.email, organizer ? viewer.name ?? "Trip organizer" : shared.traveler.name).id : undefined} travelerName={organizer ? viewer?.name : byCode && codeHolder ? codeHolder.name : shared.traveler.name} tripTimeZone={timeZone} pushPublicKey={process.env.VAPID_PUBLIC_KEY} syncedAt={new Date().toISOString()} initialScreen={screen === "alerts" ? "alerts" : screen === "messages" || organizer ? "messages" : undefined} />
    </main>
  );
}
