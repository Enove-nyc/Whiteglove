import Link from "next/link";
import AndroidBetaCta from "@/components/AndroidBetaCta";
import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";
import { ANDROID_PLAY_STORE_URL, ANDROID_PLAY_TESTING_URL } from "@/lib/android-app";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Join the Android beta | White Glove Itineraries",
  description:
    "Open testing for the White Glove Itineraries Android app is opening soon. Join the test on Google Play; the app appears in the Play Store when the beta is released.",
  path: "/android-beta",
  brand: "itineraries",
});

export default function AndroidBetaPage() {
  return (
    <div className="flex min-h-screen flex-col bg-[#F7F4EE] text-[#15204A]">
      <Navbar brand="itineraries" />
      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-14 sm:px-8 sm:py-20">
        <p className="text-xs font-bold uppercase tracking-widest text-[#795a26]">Open testing is opening soon</p>
        <h1 className="mt-3 font-[family-name:var(--font-display)] text-4xl font-semibold leading-tight sm:text-5xl">
          Join the Android beta
        </h1>
        <p className="mt-4 max-w-xl text-lg leading-relaxed text-slate-700">
          Anyone with an Android phone can join the White Glove Itineraries beta and take the itinerary, trip chat, tickets, and updates along. Open testing is opening soon: join the test now, and the app will appear in Google Play when the beta is released. This is a beta, so a few things may still change.
        </p>
        <ol className="mt-6 max-w-xl list-decimal space-y-2 pl-5 text-base leading-relaxed text-slate-700">
          <li>Sign in to Google Play with the same Google account you will use on the phone.</li>
          <li>
            Open the{" "}
            <a href={ANDROID_PLAY_TESTING_URL} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
              opt-in link
            </a>{" "}
            and accept the test.
          </li>
          <li>
            Install or update the app from the{" "}
            <a href={ANDROID_PLAY_STORE_URL} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
              Play Store
            </a>{" "}
            (not a sideloaded APK) once the beta is available. That listing works only after you opt in.
          </li>
        </ol>
        <div className="mt-7">
          <AndroidBetaCta />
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
