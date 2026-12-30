import { tripBarDates } from "@/lib/trip-bar";
import { SAMPLE_TRIP_CODE } from "@/data/sample-itinerary";
import { Icon } from "@/components/icons/Icon";
import { AppSignOut } from "@/components/companion/FamilyTripShell";
import Link from "next/link";
import AppCodeEntry from "@/components/companion/AppCodeEntry";
import ClientCodeMemory from "@/components/companion/ClientCodeMemory";
import TripCompanionCode from "@/components/companion/TripCompanionCode";
import MyTripsBrowser from "@/components/MyTripsBrowser";
import ContinueDraft from "@/components/ContinueDraft";
import type { getCurrentAccountSummary, getTrips, listTravelerInvites } from "@/lib/account-store";
import { pageMetadata } from "@/lib/seo";
import LanguageSwitch from "@/components/LanguageSwitch";

type Account = Awaited<ReturnType<typeof getCurrentAccountSummary>>;
type Trips = Awaited<ReturnType<typeof getTrips>>;
type Invites = Awaited<ReturnType<typeof listTravelerInvites>>;

export function appHomeMetadata(brand: "kosher" | "itineraries") {
  return pageMetadata({ title: brand === "itineraries" ? "Your trip companion — White Glove Itineraries" : "Your trip companion — White Glove Kosher Travel", description: "Your itinerary, personal travel wallet and trip group chat.", path: "/app", noIndex: true });
}

/** The /app home screen. Shared by the page and its prerendered signed-out twin (lib/static-variants.ts). */
export default function AppHomeView({ account = null, itineraries, remembered = "", rememberedTrip = null, invitePage = 0, invites = [], hasMore = false, trips = [], personalCodes = false }: {
  account?: Account; personalCodes?: boolean; itineraries: boolean; remembered?: string; rememberedTrip?: unknown; invitePage?: number; invites?: Invites["invites"]; hasMore?: boolean; trips?: Trips;
}) {
  return (
    <main className="min-h-dvh bg-[#F6F0E6] text-[#2E211A]">
      <header className="border-b border-slate-200 bg-white pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex min-h-16 max-w-lg items-center gap-3 px-5">
          {/* App icon, not the marketing navigation. */}
          <div className="grid size-10 place-items-center rounded-xl bg-[#2E211A] text-[var(--accent-fill)]"><Icon name="suitcase" className="size-6" /></div>
          <span className="min-w-0 flex-1 text-base font-bold">White Glove Itineraries</span>
          <LanguageSwitch compact />
          {account && <Link href="/app/settings" aria-label="Manage account" className="grid size-11 place-items-center rounded-full bg-slate-100"><Icon name="account" className="size-5" /></Link>}
        </div>
      </header>
      {remembered && !rememberedTrip && <ClientCodeMemory path={null} />}
      <div className="mx-auto max-w-lg space-y-5 px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-6">
        <ContinueDraft />
        <div className={account ? "" : "rounded-2xl bg-[#2E211A] p-5 text-white"}>
          <h1 className="text-3xl font-bold tracking-tight">{account ? "My trips" : "Welcome"}</h1>
          <p className={account ? "mt-2 text-sm leading-relaxed text-slate-600" : "mt-2 text-sm leading-relaxed text-white/85"}>{account ? "Your invitations and trips follow your account. You can sign in on any device." : "Your trip, messages and wallet, together in one place."}</p>{!account && <div className="mt-4 flex flex-wrap gap-2">{([{name:"Trip",icon:"list"},{name:"Messages",icon:"chat"},{name:"Wallet",icon:"wallet"}] as const).map(item=><div key={item.name} className="flex min-w-max flex-1 basis-[6.5rem] flex-col items-center gap-2 rounded-xl bg-white/10 p-3 text-center text-xs font-semibold"><Icon name={item.icon} className="size-6 text-[var(--accent-fill)]"/>{item.name}</div>)}</div>}
        </div>
        {!account && <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="text-lg font-bold">Find your trips</h2>
          <p className="text-sm text-slate-600">Sign in with your own email and password. Your trips, chat identity and assigned tickets follow you to every device.</p>
          <div className="grid gap-2">
            <Link href="/itinerary" className="flex min-h-[52px] items-center justify-center rounded-xl bg-[#2E211A] px-4 font-semibold text-white">Start a trip</Link>
            <Link href="/join" className="flex min-h-[52px] items-center justify-center rounded-xl border border-slate-300 px-4 font-semibold">Join a trip</Link>
            <Link href="/login?next=%2Fapp%3Fenter%3D1" className="flex min-h-[52px] items-center justify-center rounded-xl border border-slate-300 px-4 font-semibold">Sign in</Link>
          </div>
        </section>}
        {(invites.length > 0 || invitePage > 0 || hasMore) && <section aria-labelledby="invited-trips">
          <h2 id="invited-trips" className="mb-2 text-sm font-bold text-slate-600">Shared with you</h2>
          <ul className="space-y-2">{invites.map(({ shareId, title }) => <li key={shareId}><Link href={`/t/${encodeURIComponent(shareId)}/app`} prefetch={false} className="flex min-h-[76px] items-center gap-3 rounded-xl border border-slate-200 bg-white p-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#F3E2D8]"><Icon name="suitcase" className="size-5" /></span><span className="min-w-0 flex-1 font-semibold">{title}</span><span aria-hidden="true" className="text-xl text-slate-500">›</span></Link></li>)}</ul>
          {(invitePage > 0 || hasMore) && <nav aria-label="Shared trip pages" className="mt-3 flex justify-between text-sm font-semibold">{invitePage > 0 ? <Link href={`/app?enter=1&invitePage=${invitePage-1}`} className="inline-flex min-h-11 items-center underline">Newer trips</Link> : <span/>}{hasMore && <Link href={`/app?enter=1&invitePage=${invitePage+1}`} className="inline-flex min-h-11 items-center underline">Older trips</Link>}</nav>}
        </section>}
        {account && (trips.length > 0 || invites.length > 0) && <section aria-label="Saved trips"><h2 className="mb-2 text-sm font-bold text-slate-600">Created by you</h2><MyTripsBrowser trips={trips.map(trip => ({ id: trip.id, name: trip.name, startDate: trip.startDate, endDate: trip.endDate, destination: trip.destination, draft: !trip.shared, node: <div className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-3">{trip.cover ? <img src={trip.cover} alt="" className="size-11 shrink-0 rounded-xl object-cover" /> : <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#F3E2D8]"><Icon name="suitcase" className="size-5"/></span>}<div className="min-w-0"><h3 className="font-semibold">{trip.name}</h3>{trip.startDate && <p className="mt-1 text-xs text-slate-600">{tripBarDates({startDate:trip.startDate,endDate:trip.endDate})}</p>}{(trip.members?.length || account?.avatarMediaId) ? <span className="mt-1 flex -space-x-1" aria-label="Trip members">{account?.avatarMediaId ? <img src={`/api/media?id=${encodeURIComponent(account.avatarMediaId)}`} alt="" className="size-6 rounded-full border border-white object-cover" /> : null}{(trip.members ?? []).map((name) => <span key={name} title={name} className="grid size-6 place-items-center rounded-full border border-white bg-[#F3E2D8] text-[10px] font-bold text-[var(--navy)]">{name.slice(0, 1).toUpperCase()}</span>)}</span> : null}</div></div><TripCompanionCode tripId={trip.id} openDirectly /><Link href={"/itinerary?trip=" + encodeURIComponent(trip.id)} className="mt-2 inline-flex min-h-11 items-center font-semibold underline">Edit itinerary</Link></div>})).concat(invites.map(({ shareId, title }) => ({ id: "shared-" + shareId, name: title, startDate: "", endDate: "", destination: title, draft: false, sharedWithMe: true, node: <div className="rounded-xl border border-slate-200 bg-white p-4"><h3 className="font-semibold">{title}</h3><Link href={"/t/" + encodeURIComponent(shareId) + "/app"} className="mt-2 inline-flex min-h-11 items-center rounded-xl bg-[#2E211A] px-5 text-sm font-semibold text-white">Open trip</Link></div> })))} /></section>}
        {account && !trips.length && !invites.length && !hasMore && invitePage === 0 && <section className="rounded-xl border border-slate-200 bg-white p-4"><h2 className="font-semibold">No trips yet</h2><p className="mt-1 text-sm text-slate-600">Open an invitation below, or build a trip on the White Glove website.</p><Link href="/itinerary" className="mt-2 inline-flex min-h-11 items-center font-semibold">Start an itinerary ›</Link></section>}
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="text-lg font-bold">Have an invitation?</h2>
          <p className="text-sm text-slate-600">Paste the invitation sent to your own email, or enter your personal trip code.</p>
          <AppCodeEntry personalCodes={personalCodes} />
        </section>
        {itineraries && <Link href={`/i/${SAMPLE_TRIP_CODE}/app`} className="flex min-h-[58px] items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 font-semibold"><span className="flex items-center gap-3"><Icon name="map-pin" className="size-5" /> View sample trip</span><span aria-hidden="true">›</span></Link>}
        {account && <AppSignOut />}
        {itineraries && process.env.NEXT_PUBLIC_ITINERARIES_PLAY_STORE_AVAILABLE === "1" && <a href="https://play.google.com/store/apps/details?id=com.whitegloveitineraries.family" className="inline-flex min-h-11 items-center text-sm font-semibold">Get it on Google Play</a>}
        <details className="rounded-xl bg-white px-4 text-sm text-slate-600"><summary className="min-h-12 cursor-pointer py-3 font-semibold">Help and about</summary><div className="divide-y divide-slate-100">{[["Contact support", "/contact?app=1"], ["Suggest an improvement", "/contact?app=1&reason=app-feedback"], ["Privacy policy", "/privacy?app=1"], ["Terms of use", "/terms?app=1"]].map(([label, href]) => <Link key={href} href={href} prefetch={false} className="flex min-h-12 items-center justify-between">{label}<span aria-hidden="true">›</span></Link>)}</div></details>
      </div>
    </main>
  );
}
