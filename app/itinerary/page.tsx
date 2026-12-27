import Link from "next/link";
import { getAppPrefs } from "@/lib/app-prefs-store";
import { accountCookieName, getCurrentAccountData } from "@/lib/account-store";
import { pageMetadata } from "@/lib/seo";
import { cookies } from "next/headers";
import Footer from "@/components/Footer";
import ItineraryBuilder from "@/components/ItineraryBuilder";
import Navbar from "@/components/Navbar";
import SharedWithMe from "@/components/SharedWithMe";
import TravelEssentials from "@/components/TravelEssentials";
import { PageHeader } from "@/components/ui/PageHeader";
import { allCrossings } from "@/lib/border-store";
import { readAssumptions } from "@/lib/planner-settings-store";
import { currentBrand } from "@/lib/site-brand";
import TripContextBar from "@/components/TripContextBar";
import DocumentLang from "@/components/DocumentLang";
import { pageLang, SHARE_COPY } from "@/lib/page-lang";
import RememberLang from "@/components/RememberLang";
import PlannerLang from "@/components/PlannerLang";

// Brand-aware: /itinerary is one of the itineraries domain's own pages too.
export async function generateMetadata() {
  const itineraries = (await currentBrand()) === "itineraries";
  return pageMetadata({
    title: itineraries ? "Itinerary planner — White Glove Itineraries" : "Itinerary planner — White Glove Kosher Travel",
    description: "Build your trip day by day — flights, hotels, and stops — with automatic checks and a printable itinerary.",
    path: "/itinerary",
    noIndex: true,
  });
}

// The `ask` hand-off used to arrive here, because the travel assistant lived on
// this page. It has its own page now — app/assistant — and this one is the
// planner again, so there is no question to read out of the address.
export default async function ItineraryPage({ searchParams }: { searchParams?: Promise<{ lang?: string }> }) {
  const lang = pageLang((await searchParams)?.lang);
  const copy = SHARE_COPY[lang];
  // Open to everyone (AGENTS.md, 18 November 2026). A signed-in traveler's
  // trips are saved to their account as before; anybody else builds a trip
  // that lives only in their own browser — nothing stored on our side.
  const account = await getCurrentAccountData((await cookies()).get(accountCookieName())?.value);
  const guest = !account?.email;
  // Itineraries is not a kosher product — the builder hides kosher/heritage-
  // specific tools (kevarim, zmanim, kosher food nearby) on that brand.
  const itineraries = (await currentBrand()) === "itineraries";
  /**
   * Whether this account asked for the kosher & Shabbos layer — the switch on
   * /account (AppPrefs.kosherFeatures). It decides whether the planner offers
   * zmanim at all on this brand. Read here rather than in the builder: a
   * component may not go to a store while it renders, and the answer is the
   * same for the whole page.
   */
  const [kosher, crossings, assume] = await Promise.all([
    itineraries
      ? account?.email
        ? getAppPrefs(account.email).then((p) => p.kosherFeatures).catch(() => false)
        : Promise.resolve(false)
      : Promise.resolve(true),
    allCrossings(),
    readAssumptions(),
  ]);
  // No starting templates: they were built from the directory, which is the
  // owner's alone now (lib/public-access.ts).
  const templates: never[] = [];

  return (
    <main lang={lang} dir={lang === "he" ? "rtl" : "ltr"} className="min-h-screen bg-[var(--cream)]">
      <RememberLang /><PlannerLang lang={lang} /><DocumentLang lang={lang} dir={lang === "he" ? "rtl" : "ltr"} />
      <Navbar />
      {/* Which trip this is, and the trip's other screens. Renders nothing
          for a plan that can only reach one of them. */}
      {!guest && <TripContextBar current="/itinerary" />}

      <section className="border-b border-[var(--gold-light)] bg-white px-5 py-5 sm:px-8 sm:py-7">
        <div className="mx-auto max-w-7xl">
          <PageHeader title={copy.planner} />
          {itineraries && <p className="mt-1 text-sm text-slate-600">{copy.plannerIntro}</p>}
          {!guest && itineraries && <Link className="mt-3 inline-flex min-h-11 items-center font-semibold underline" href="/itinerary/inbox">{copy.chats}</Link>}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-5 sm:px-8 sm:py-7">
        <div className="itinerary-planner">
          {!guest && <SharedWithMe />}
          <ItineraryBuilder crossings={crossings} today={new Date().toISOString().slice(0, 10)} assume={assume} templates={templates} itineraries={itineraries} kosher={kosher} guest={guest} />
        </div>

      </section>

      {/* Booking partners remain on this site, after the traveler’s planner. */}
      <TravelEssentials
        pageType="itinerary"
        heading={copy.essentials}
        intro={copy.essentialsIntro}
        placement="itinerary-essentials"
      />

      <Footer minimal={itineraries} />
    </main>
  );
}

