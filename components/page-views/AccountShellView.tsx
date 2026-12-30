import AccountTripsList from "@/components/AccountTripsList";
import AccountFold from "@/components/AccountFold";
import AiLinkPanel from "@/components/AiLinkPanel";
import DisplaySettings from "@/components/DisplaySettings";
import TravelerProfileCard from "@/components/TravelerProfileCard";
import TwoFactorCard from "@/components/TwoFactorCard";
import SharingPanel from "@/components/SharingPanel";
import TravelStatsCard from "@/components/TravelStatsCard";
import OldTripsCard from "@/components/OldTripsCard";
import FreeCancelCard from "@/components/FreeCancelCard";
import CarbonCard from "@/components/CarbonCard";
import ReminderSettingsCard from "@/components/ReminderSettingsCard";
import CurrencyConverter from "@/components/CurrencyConverter";
import AirportStatusCard from "@/components/AirportStatusCard";
import DevelopmentNotice from "@/components/DevelopmentNotice";
import Link from "next/link";
import TravelPreferencesPanel from "@/components/TravelPreferencesPanel";
import RecentPlaces from "@/components/RecentPlaces";
import ForwardingAddress from "@/components/ForwardingAddress";
import AccountPlanPanel from "@/components/AccountPlanPanel";
import AccountRoutePanel from "@/components/AccountRoutePanel";
import AccountSettings from "@/components/AccountSettings";
import Footer from "@/components/Footer";
import { PageHeader } from "@/components/ui/PageHeader";
import { LinkButton } from "@/components/ui/Button";
import LogoutButton from "@/components/LogoutButton";
import Navbar from "@/components/Navbar";
import { describeLimits, limitsFor } from "@/lib/account-limits";
import AccountShellLive, { AccountBusinessPanels } from "@/components/AccountShellLive";

/**
 * Signed-in /account shell, prerendered by Next as a static twin.
 * Personal fields are filled in the browser from /api/account/me.
 */
export default function AccountShellView({ lang = "en" }: { lang?: "en" | "es" | "he" }) {
  return (
    <>
      <AccountShellLive />
    <main className="wg-account min-h-screen bg-[var(--cream)]" lang={lang} dir={lang === "he" ? "rtl" : undefined}>
      <Navbar />
      <DevelopmentNotice />
      <section className="mx-auto max-w-5xl px-5 py-14 sm:px-8 sm:py-20">
        <PageHeader
          eyebrow="Your account"
          title="Welcome, Traveler."
          description="Signed in as ."
        />

      <AccountTripsList />
        {/* WHAT HAS CHANGED SINCE THEY PLANNED IT — above the trips rather
            than below, because a delayed flight or a level-4 advisory is the
            one thing on this page that will not wait. Draws nothing at all
            when nothing has changed, which is most visits. */}
        <div id="account-updates-slot" />

        {/* Itineraries, Route, Favorites. */}

        <AccountRoutePanel />

        {/* The address to forward a booking to. In the planner it sits inside
            Smart Import, which is where it is least useful — forwarding is
            done in a mail app, so the address has to be somewhere it can be
            copied from. Absent entirely until inbound mail is actually wired. */}
        <ForwardingAddress />

        <AccountFold id="account-trip-tools" title="Trip tools" icon="🧳">
        <section aria-labelledby="account-packing" className="mt-8">
          <h2 id="account-packing" className="font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">Packing list</h2>
          <p className="mt-2 text-sm leading-6 text-stone-600">
            An AI-suggested checklist for the trip in your planner right now — destinations, dates and planned stops.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <LinkButton href="/packing">Open packing list</LinkButton>
            <LinkButton href="/optimize" variant="secondary">Review your itinerary</LinkButton>
            <LinkButton href="/translate" variant="secondary">Translate your itinerary</LinkButton>
          </div>
        </section>

        {/* TRAVEL PREFERENCES — the memory, and the screen that makes it one
            rather than a rumour. Above Details on purpose: Details is identity,
            billing and advisor tooling, and this belongs to every account
            including the free one. Deliberately NOT inside the app card, which
            is gated on a paid plan. */}
        {/* Where they had got to, above the preferences: this is the thing
            somebody signs in to continue, and it is deliberately its own list
            with its own forget button — it never feeds the preferences and is
            never sent to an assistant. */}
        </AccountFold>

        <AccountFold id="account-preferences-group" title="Preferences" icon="⚙️">
        <RecentPlaces />

        <section aria-labelledby="account-preferences" className="mt-8">
          <h2 id="account-preferences" className="font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">
            Travel preferences
          </h2>
          <TravelPreferencesPanel />
        </section>

        </AccountFold>

        <AccountFold id="account-details-group" title="Details" icon="👤">
        <section aria-labelledby="account-details" className="mt-8">
          <h2 id="account-details" className="font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">Details</h2>
          <div className="mt-4">
            <AccountSettings initial={{ email: "" }} live />
          </div>
          <AccountPlanPanel plan="free" openRequest={null} limitsLine={describeLimits("free", limitsFor("free"))} usageLine="You have 0 trips. You can print as many copies as you like." offer={null} live />
          <AccountBusinessPanels />
        </section>

        </AccountFold>

        <AccountFold id="account-more" title="More settings" icon="⋯">
        <section aria-labelledby="account-help" className="mt-10">
          <h2 id="account-help" className="font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">Need help?</h2>
          <p className="mt-4 max-w-2xl text-sm leading-7 text-stone-600">
            We support every part of White Glove by email — your account, a payment, a trip, or anything on the site.{" "}
            <Link
              href="/contact?reason=help"
              className="font-semibold text-[var(--navy)] underline decoration-[var(--gold)] decoration-2 underline-offset-4"
            >
              Get help
            </Link>{" "}
            and we’ll get back to you.
          </p>
        </section>

        <DisplaySettings />
        <TravelerProfileCard />
        <TwoFactorCard />
        <SharingPanel />
        <TravelStatsCard />
      <OldTripsCard />
      <FreeCancelCard />
      <CarbonCard />
      <ReminderSettingsCard />
      <CurrencyConverter />
      <AirportStatusCard />
      <p className="mt-4"><a href="/api/account/export" className="text-sm font-semibold underline">Export my trips</a></p>
        <AiLinkPanel />
        <section aria-labelledby="account-deletion-heading" className="mt-10">
          <h2 id="account-deletion-heading" className="font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">Delete account</h2>
          <Link href="/privacy#account-deletion" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">Request deletion of your account and data</Link>
        </section>
        </AccountFold>
        <section aria-labelledby="account-sign-out" className="mt-8">
          <h2 id="account-sign-out" className="font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">Sign out</h2>
          <div className="mt-4">
            <LogoutButton />
          </div>
        </section>
      </section>
      <Footer minimal />
    </main>
    </>
  );
}
