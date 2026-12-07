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
    <div className="flex min-h-screen flex-col bg-[#F7F4EE] text-[#15204A]">
      <Navbar brand="itineraries" />
      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-14 sm:px-8 sm:py-20">
        <h1 className="font-[family-name:var(--font-display)] text-4xl font-semibold leading-tight sm:text-5xl">Try the Android beta</h1>
        <p className="mt-4 max-w-xl text-lg leading-relaxed text-slate-700">
          Take your itinerary, trip chat, tickets, and updates with you in the White Glove Itineraries app.
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <a href={betaUrl} className="inline-flex min-h-12 items-center rounded-xl bg-[#15204A] px-5 font-semibold text-white">
            Join the beta on Google Play
          </a>
          <Link href="/i/12345678/app" className="inline-flex min-h-12 items-center rounded-xl border border-slate-300 bg-white px-5 font-semibold">
            Try the sample trip
          </Link>
        </div>
        <div className="mt-6 flex flex-wrap gap-x-6 text-sm">
          <Link href="/app?enter=1" className="inline-flex min-h-11 items-center font-semibold underline">Open my trips in the browser</Link>
          <Link href="/contact?reason=app-feedback" className="inline-flex min-h-11 items-center font-semibold underline">Suggest an improvement</Link>
        </div>
      </main>
      <Footer brand="itineraries" />
    </div>
  );
}
