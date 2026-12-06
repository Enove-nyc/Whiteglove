import Link from "next/link";
import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";
import { pageMetadata } from "@/lib/seo";

const betaUrl = "https://play.google.com/apps/testing/com.whitegloveitineraries.family";

export const metadata = pageMetadata({
  title: "Android beta | White Glove Itineraries",
  description: "Join the White Glove Itineraries Android beta through Google Play and try the traveler app with your family.",
  path: "/android-beta",
  brand: "itineraries",
});

export default function AndroidBetaPage() {
  return (
    <div className="flex min-h-screen flex-col bg-[#faf9f6] text-[#15204A]">
      <Navbar brand="itineraries" />
      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-14 sm:px-8 sm:py-20">
        <h1 className="font-[family-name:var(--font-display)] text-4xl font-semibold leading-tight sm:text-5xl">Try the Android beta</h1>
        <p className="mt-4 max-w-xl text-lg leading-relaxed text-slate-700">
          Take your itinerary, trip chat, tickets, and updates with you in the White Glove Itineraries app.
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <a href={betaUrl} className="inline-flex min-h-12 items-center rounded-xl bg-[#15204A] px-5 font-semibold text-white">
            Check beta availability on Google Play
          </a>
          <Link href="/i/12345678/app" className="inline-flex min-h-12 items-center rounded-xl border border-slate-300 bg-white px-5 font-semibold">
            Try the sample trip
          </Link>
        </div>
        <section className="mt-9 border-t border-slate-200 pt-6" aria-labelledby="join-beta-heading">
          <h2 id="join-beta-heading" className="text-xl font-bold">How to join</h2>
          <ol className="mt-3 list-decimal space-y-2 pl-5 leading-relaxed text-slate-700">
            <li>Open Google Play and sign in with the Google account you use on your Android phone.</li>
            <li>Join the test when Google Play offers it, then install the app from the store.</li>
          </ol>
          <p className="mt-4 text-sm text-slate-600">
            Google Play controls availability by country or region. If the beta isn’t available to you yet, you can still open your trip in the browser.
          </p>
          <Link href="/app?enter=1" className="mt-2 inline-flex min-h-11 items-center font-semibold underline">Open my trips in the browser</Link>
        </section>
        <p className="mt-6 text-sm text-slate-700">
          Tried the beta? <Link href="/contact" className="inline-flex min-h-11 items-center font-semibold underline">Send feedback</Link>
        </p>
      </main>
      <Footer brand="itineraries" />
    </div>
  );
}
