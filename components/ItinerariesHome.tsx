import Image from "next/image";
import Link from "next/link";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import GooglePlayBadge from "@/components/GooglePlayBadge";
import TravelSearch, { type TravelSearchPrefill } from "@/components/TravelSearch";
import { TRAVEL_TABS, type TravelTab } from "@/lib/travel-tabs";
import { SAMPLE_ITINERARIES } from "@/data/sample-itineraries";
import { Icon, type IconName } from "@/components/icons/Icon";
import ContinueDraft from "@/components/ContinueDraft";
import { discoveryPhotos } from "@/data/discovery-photos.generated";
import FirstVisitWelcome from "@/components/FirstVisitWelcome";

const starts: { title: string; body: string; href: string; icon: IconName; label: string }[] = [
  { title: "Import a booking", body: "Already booked something? Bring in the details from your confirmation.", href: "/itinerary?import=1", icon: "paperclip", label: "Import booking" },
  { title: "Use a template", body: "Start with a day-by-day plan and customize it for your own trip.", href: "/sample-itineraries", icon: "map-pin", label: "Explore templates" },
  { title: "Join a trip", body: "Open a trip someone shared with you.", href: "/join", icon: "suitcase", label: "Join a trip" },
];

export default function ItinerariesHome({ initialTab, prefill }: { initialTab?: TravelTab; prefill?: TravelSearchPrefill } = {}) {
  const asked = Boolean(initialTab || (prefill && Object.values(prefill).some(Boolean)));
  return <main className="wg-itineraries-home min-h-screen bg-[#faf9f6] text-[#2E211A]">
    <Navbar brand="itineraries" />
    <FirstVisitWelcome />
    {asked ? <section id="search" className="mx-auto max-w-6xl px-4 py-8 sm:px-6"><h1 className="mb-5 text-3xl font-bold">Find travel</h1><TravelSearch key={initialTab ?? "flights"} initialTab={initialTab} prefill={prefill}/></section> : <>
    <section className="mx-auto grid max-w-7xl gap-5 px-5 pt-7 sm:px-8 lg:grid-cols-[1fr_1fr] lg:items-center lg:gap-12 lg:py-12">
      <div>
        <p className="mb-4 inline-flex rounded-full border border-[var(--accent-fill)] bg-white px-3 py-1.5 text-xs font-semibold tracking-wide text-[var(--accent-text)]">Your travel plans, together</p>
        <h1 className="max-w-xl font-[family-name:var(--font-display)] text-[clamp(2.2rem,5vw,4.5rem)] font-semibold leading-[1.04] tracking-tight text-[#2E211A]">Book the trip. Build the itinerary.</h1>
        <p className="mt-4 max-w-lg text-base leading-relaxed text-slate-600 sm:text-lg">Book flights, hotels and more with our travel partners, then keep every booking, daily plan, document and trip conversation in one itinerary. Share it with everyone traveling and take it along on your phone.</p>
        <div className="mt-5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
          <Link href="/itinerary" className="inline-flex min-h-[50px] items-center justify-center rounded-xl bg-[#2E211A] px-3 text-center text-sm font-semibold text-white sm:px-5 sm:text-base">Start an itinerary <span aria-hidden="true" className="ml-2 hidden sm:inline">→</span></Link>
          <Link href="/#search" className="inline-flex min-h-[50px] items-center justify-center rounded-xl border border-slate-300 bg-white px-3 text-center text-sm font-semibold sm:px-5 sm:text-base">Find travel</Link>
          <Link href="/assistant" className="inline-flex min-h-[50px] items-center justify-center rounded-xl border border-slate-300 bg-white px-3 text-center text-sm font-semibold sm:px-5 sm:text-base">Ask AI</Link>
        </div>
        <p className="mt-3 flex items-center gap-2 text-sm text-slate-600"><Icon name="check" className="size-4 text-[var(--accent-text)]" /> No account needed to start</p>
        <ContinueDraft />
      </div>
      <div className="relative hidden min-h-[365px] overflow-hidden rounded-[28px] bg-[#2E211A] lg:block">
        <Image src="/photos/home-lake-como.webp" alt="Historic waterfront villas on Lake Como, Italy" fill priority sizes="(min-width:1024px) 50vw, 100vw" className="object-cover"/>
        <div className="absolute inset-0 bg-gradient-to-t from-[#102039]/65 via-transparent to-transparent"/>
        <Link href="/sample-itinerary" className="absolute bottom-7 right-7 w-[265px] rounded-2xl border border-white/40 bg-white p-4 shadow-2xl">
          <div className="flex items-center justify-between"><span className="text-xs font-bold text-[var(--accent-text)]">TRIP PREVIEW</span><Icon name="suitcase" className="size-5"/></div>
          <p className="mt-2 text-xl font-bold">Lake Como</p><p className="mt-1 text-xs text-slate-600">8 days / 7 nights</p>
          <div className="mt-3 space-y-2">{([{ icon: "plane", title: "Flight to Milan" }, { icon: "bed", title: "Stay in Bellagio" }, { icon: "map-pin", title: "Explore the lake" }] as {icon:IconName;title:string}[]).map(x=><div key={x.title} className="flex items-center gap-2 rounded-lg bg-[#f2f4f8] p-2.5 text-sm font-semibold"><Icon name={x.icon} className="size-4"/>{x.title}</div>)}</div>
          <p className="mt-3 text-xs font-semibold">View sample trip →</p>
        </Link>
        <Link href="/i/12345678/app" className="absolute bottom-7 left-7 rounded-xl bg-white/90 px-3 py-2 text-xs font-semibold text-[#2E211A]">Try the app demo</Link>
              </div>
    </section>
    <section aria-labelledby="start-heading" className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-14">
      <h2 id="start-heading" className="font-[family-name:var(--font-display)] text-3xl font-semibold sm:text-4xl">Start wherever you are.</h2>
      <p className="mt-2 max-w-3xl text-sm text-slate-600">Guest drafts stay in your current browser. Sign in when you want to save, sync, or invite your travelers.</p>
      <div className="mt-6 grid gap-3 md:grid-cols-3">{starts.map(x=><Link key={x.href} href={x.href} className="group flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-[var(--accent-fill)] hover:shadow-md"><span className="grid size-11 place-items-center rounded-xl bg-[#eef0f6]"><Icon name={x.icon} className="size-6"/></span><h3 className="mt-4 text-lg font-bold">{x.title}</h3><p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">{x.body}</p><span className="mt-4 font-semibold">{x.label} <span aria-hidden="true">→</span></span></Link>)}</div>
    </section>
    <section id="search" aria-labelledby="booking-heading" className="mx-auto max-w-7xl scroll-mt-24 px-5 pt-6 sm:px-8 lg:pt-0">
      <div className="rounded-2xl border border-[#e2dfd8] bg-white p-4 shadow-sm sm:p-6">
        <div className="mb-3 flex items-baseline justify-between gap-3"><div><h2 id="booking-heading" className="text-xl font-bold">Find your travel</h2><p className="mt-1 text-sm text-slate-600">Search booking partners, then add reservations to your trip.</p></div></div>
        <nav aria-label="Find travel" className="md:hidden"><ul className="grid grid-cols-2 gap-2">{TRAVEL_TABS.map(item=><li key={item.id}><Link href={item.href} className="flex min-h-12 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold"><Icon name={item.icon} className="size-5 shrink-0 text-[var(--accent-text)]"/>{item.label}</Link></li>)}</ul></nav>
        <div className="hidden md:block"><TravelSearch initialTab={initialTab} prefill={prefill}/></div>
      </div>
    </section>
    <section className="mx-auto max-w-7xl px-5 pt-6 sm:px-8 lg:hidden"><div className="relative flex min-h-40 items-end overflow-hidden rounded-2xl bg-[#2E211A] p-4 text-white"><Image src="/photos/home-lake-como.webp" alt="Lake Como waterfront" fill sizes="100vw" className="object-cover"/><div className="absolute inset-0 bg-gradient-to-r from-[#2E211A]/90 to-transparent"/><Link href="/sample-itinerary" className="relative flex min-h-12 flex-col justify-center"><span className="text-xs font-bold text-[var(--accent-fill)]">Sample trip</span><span className="mt-1 text-xl font-bold">Lake Como, Italy</span><span className="mt-1 text-sm font-semibold">View sample trip →</span></Link></div></section>

    <section className="border-y border-[#e5e1d8] bg-white">
      <div className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-14">
        <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-widest text-[var(--accent-text)]">A little inspiration</p><h2 className="mt-2 font-[family-name:var(--font-display)] text-3xl font-semibold sm:text-4xl">Explore itinerary templates</h2></div><Link href="/sample-itineraries" className="flex min-h-11 items-center font-semibold">View all templates →</Link></div>
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{SAMPLE_ITINERARIES.slice(0,4).map(x=><Link key={x.slug} href={`/sample-itineraries/${x.slug}`} className="group overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:shadow-lg"><div className="relative flex h-32 items-end gap-3 overflow-hidden bg-gradient-to-br from-[#F3E2D8] to-[var(--accent-tint)] p-4">{(() => { const photo = discoveryPhotos.city[`${x.city.toLowerCase().split(/,| & /)[0]}|${x.country.toLowerCase()}`]; return photo ? <Image src={photo.src} alt={photo.alt} fill sizes="(max-width: 640px) 100vw, 25vw" unoptimized className="object-cover" /> : <Icon name="map-pin" className="size-6" />; })()}<span className="relative text-xl font-bold text-white drop-shadow">{x.city}</span></div><div className="p-4"><p className="text-xs font-semibold text-[var(--accent-text)]">{x.country}</p><h3 className="mt-1 text-lg font-bold">{x.title}</h3><p className="mt-2 text-sm leading-relaxed text-slate-600">{x.summary}</p><p className="mt-3 text-sm font-semibold">View & customize →</p></div></Link>)}</div>
      </div>
    </section>
    <section className="mx-auto grid max-w-7xl gap-6 px-5 py-10 sm:px-8 sm:py-14 lg:grid-cols-2 lg:items-center">
      <div className="rounded-2xl bg-[#F3E2D8] p-5 sm:p-8"><Link href="/i/12345678/app" aria-label="Explore the Lake Como companion app" className="mx-auto block max-w-[320px] overflow-hidden rounded-[24px] border-[5px] border-[#2E211A] bg-white shadow-lg"><div className="flex items-center justify-between border-b border-slate-200 p-3"><span className="text-xs font-semibold">‹ Trips</span><span className="font-bold">Itinerary</span><Icon name="account" className="size-5"/></div><div className="space-y-2 bg-[#F6F0E6] p-3"><div className="rounded-xl bg-[#2E211A] p-3 text-white"><p className="text-xs text-[var(--accent-fill)]">SAMPLE TRIP</p><p className="mt-1 font-bold">Lake Como · 8 days</p></div><p className="text-sm font-bold">Sunday 13 June</p><div className="flex gap-2 rounded-xl bg-white p-3"><Icon name="plane" className="mt-1 size-5 shrink-0"/><div><p className="text-xs text-slate-600">18:30</p><p className="text-sm font-semibold">New York → Milan</p><p className="mt-1 text-xs font-semibold underline">Open boarding pass</p></div></div></div><div className="grid grid-cols-4 border-t border-slate-200 p-2">{([{label:"Trip",icon:"list"},{label:"Messages",icon:"chat"},{label:"Wallet",icon:"wallet"},{label:"You",icon:"account"}] as const).map(t=><span key={t.label} className="flex flex-col items-center gap-1 text-[10px] font-semibold"><Icon name={t.icon} className="size-5"/>{t.label}</span>)}</div></Link></div>
      <div><p className="text-xs font-bold uppercase tracking-widest text-[var(--accent-text)]">Ready to travel</p><h2 className="mt-2 font-[family-name:var(--font-display)] text-3xl font-semibold sm:text-4xl">Your trip goes with you.</h2><p className="mt-3 leading-relaxed text-slate-600">The traveler app keeps the schedule, family chat, wallet and updates close at hand. Invite your travelers after saving your itinerary.</p><div className="mt-5 flex flex-wrap gap-3"><Link href="/i/12345678/app" className="inline-flex min-h-12 items-center rounded-xl bg-[#2E211A] px-5 font-semibold text-white">Try the app demo</Link><Link href="/app?enter=1" className="inline-flex min-h-12 items-center rounded-xl border border-slate-300 bg-white px-5 font-semibold">My trips</Link></div><div className="mt-3"><GooglePlayBadge /></div></div>
    </section>
    </>}
    <Footer brand="itineraries"/>
  </main>;
}
