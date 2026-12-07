import Link from "next/link";
import Footer from "@/components/Footer";
import GooglePlayBadge from "@/components/GooglePlayBadge";
import Navbar from "@/components/Navbar";
import { ANDROID_PLAY_TESTING_URL } from "@/lib/android-app";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Get the Android beta on Google Play | White Glove Itineraries",
  description:
    "Anyone with an Android phone can join the White Glove Itineraries public beta. Join the test on Google Play, then install the app from Play.",
  path: "/android-beta",
  brand: "itineraries",
});

export default function AndroidBetaPage() {
  return (
    <div className="flex min-h-screen flex-col bg-[#F7F4EE] text-[#15204A]">
      <Navbar brand="itineraries" />
      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-14 sm:px-8 sm:py-20">
        <p className="text-xs font-bold uppercase tracking-widest text-[#795a26]">Public beta</p>
        <h1 className="mt-3 font-[family-name:var(--font-display)] text-4xl font-semibold leading-tight sm:text-5xl">
          Get the beta on Google Play
        </h1>
        <p className="mt-4 max-w-xl text-lg leading-relaxed text-slate-700">
          Anyone with an Android phone can join the White Glove Itineraries beta and take the itinerary, trip chat, tickets, and updates along. This is a beta, so a few things may still change as we improve the app.
        </p>
        <ol className="mt-6 max-w-xl list-decimal space-y-2 pl-5 text-base leading-relaxed text-slate-700">
          <li>Tap the Google Play badge and join the test.</li>
          <li>Install the app from Google Play.</li>
          <li>Open the app and sign in or enter your trip code, just as you would in a browser.</li>
        </ol>
        <div className="mt-7">
          <GooglePlayBadge href={ANDROID_PLAY_TESTING_URL} />
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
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
