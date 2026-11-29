import { SAMPLE_TRIP_CODE } from "@/data/sample-itinerary";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { currentBrand } from "@/lib/site-brand";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import AppCodeEntry from "@/components/companion/AppCodeEntry";
import ClientCodeMemory from "@/components/companion/ClientCodeMemory";
import TripCompanionCode from "@/components/companion/TripCompanionCode";
import { accountCookieName, getCurrentAccountSummary, getSharedItineraryByShareId, getSharedTraveler, getTrips, listTravelerInvites } from "@/lib/account-store";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";
export async function generateMetadata() {
  const brand = await currentBrand();
  return pageMetadata({ title: brand === "itineraries" ? "Your trip companion — White Glove Itineraries" : "Your trip companion — White Glove Kosher Travel", description: "Your itinerary, personal travel wallet and trip group chat.", path: "/app", noIndex: true });
}

export default async function AppPage({ searchParams }: { searchParams: Promise<{ enter?: string }> }) {
  const params = await searchParams;
  const itineraries = (await currentBrand()) === "itineraries";
  const jar = await cookies();
  const account = await getCurrentAccountSummary(jar.get(accountCookieName())?.value);
  const remembered = jar.get("wg-app-path")?.value ?? "";
  const match = /^\/(i|t)\/([A-Za-z0-9_-]+)\/app$/.exec(remembered);
  const rememberedTrip = match && (match[1] === "t"
    ? await getSharedTraveler(match[2], account?.email)
    : await getSharedItineraryByShareId(match[2]));
  if (params.enter !== "1" && rememberedTrip) redirect(remembered);
  const invites = account && itineraries ? await listTravelerInvites(account.email) : [];
  const trips = account ? await getTrips(account.email) : [];
  return (
    <>
      <Navbar minimal homeHref="/app?enter=1" bottomBar={false} />
      <main className="flex-1 bg-[#FAF8F3] px-5 pb-16 pt-[calc(2rem+env(safe-area-inset-top))] text-[#15204A] sm:px-8">
        {remembered && !rememberedTrip && <ClientCodeMemory path={null} />}
        <div className="mx-auto max-w-5xl">
          <h1 className="font-[family-name:var(--font-display)] text-4xl sm:text-5xl">Open your trip</h1>
          <p className="mt-3 text-base text-stone-700">Open your invitation to see your daily itinerary, chat, travel wallet and updates.</p>
          {itineraries && process.env.NEXT_PUBLIC_ITINERARIES_PLAY_STORE_AVAILABLE === "1" && (
            <a href="https://play.google.com/store/apps/details?id=com.whitegloveitineraries.family" className="mt-3 inline-flex min-h-11 items-center font-semibold underline underline-offset-4">Get it on Google Play</a>
          )}

          <div className="mt-8 grid items-start gap-6 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <section aria-labelledby="trip-code-title" className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
              <h2 id="trip-code-title" className="text-xl font-semibold">Open an invitation</h2>
              <p className="mb-4 mt-2 text-sm text-stone-600">Paste the link from your invitation or enter a trip code.</p>
              <AppCodeEntry />
            </section>

            <section aria-labelledby="your-trips" className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
              <h2 id="your-trips" className="text-xl font-semibold">{account ? "Your trips" : "Already have an account?"}</h2>
              {invites.length > 0 && <ul className="mt-3 space-y-2">{invites.map(({ shareId, title }) => <li key={shareId}><Link className="inline-flex min-h-11 items-center underline" href={`/t/${shareId}/app`} prefetch={false}>{title}</Link></li>)}</ul>}
              {!account ? (
                <Link href="/login?next=%2Fapp%3Fenter%3D1" className="mt-2 inline-flex min-h-11 items-center font-semibold underline">Sign in</Link>
              ) : trips.length ? (
                <ul className="mt-3 divide-y divide-stone-200">
                  {trips.map((trip) => (
                    <li key={trip.id} className="py-4">
                      <h3 className="font-semibold">{trip.name}</h3>
                      <TripCompanionCode tripId={trip.id} openDirectly />
                    </li>
                  ))}
                </ul>
              ) : invites.length === 0 ? (
                <>
                  <p className="mt-2 text-stone-600">You don’t have any saved trips yet.</p>
                  <Link href="/itinerary" className="mt-4 inline-flex min-h-11 items-center font-semibold underline underline-offset-4">Start an itinerary</Link>
                </>
              ) : null}
            </section>
            {itineraries && <details className="rounded-2xl border border-stone-200 bg-white p-5 text-sm"><summary className="min-h-11 cursor-pointer font-semibold">Use White Glove on your phone</summary><p className="mt-2 leading-6 text-stone-600">On iPhone or iPad, open in Safari and use Share → Add to Home Screen. On Android, use the browser menu to install the app when available. You can always open a trip link in your browser.</p></details>}
            {itineraries && <Link href={`/i/${SAMPLE_TRIP_CODE}/app`} className="inline-flex min-h-11 items-center self-start font-semibold underline">Try a sample</Link>}
          </div>
        </div>
      </main>
      <Footer inApp />
    </>
  );
}
