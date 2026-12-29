"use client";

import Link from "next/link";
import Image from "next/image";
import type { PlacePhoto } from "@/lib/discovery-photo-types";
import { useMemo, useState } from "react";
import { Icon } from "@/components/icons/Icon";

export type TemplateCard = { href: string; title: string; city: string; country: string; summary: string; days: number; photo?: PlacePhoto };

export default function ItineraryTemplateExplorer({ templates }: { templates: TemplateCard[] }) {
  const [query, setQuery] = useState("");
  const [country, setCountry] = useState("");
  const [duration, setDuration] = useState("");
  const countries = useMemo(() => [...new Set(templates.map(t => t.country))].sort(), [templates]);
  const matches = templates.filter(t => {
    const terms = query.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(/\s+/).filter(Boolean);
    const hay = [t.title, t.city, t.country, t.summary].join(" ").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ");
    return (!terms.length || terms.every(term => hay.includes(term))) &&
      (!country || t.country === country) &&
      (!duration || (duration === "short" ? t.days <= 3 : duration === "week" ? t.days >= 4 && t.days <= 7 : t.days >= 8));
  });
  return <>
    <section aria-label="Filter templates" className="mt-7 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
        <label className="block"><span className="text-sm font-semibold">Search destinations</span><span className="relative mt-1 block"><Icon name="search" className="pointer-events-none absolute left-3 top-3.5 size-5 text-slate-500"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="e.g. Paris, France" className="min-h-12 w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3 text-base"/></span></label>
        <label><span className="text-sm font-semibold">Country</span><select value={country} onChange={e=>setCountry(e.target.value)} className="mt-1 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3"><option value="">All countries</option>{countries.map(c=><option key={c}>{c}</option>)}</select></label>
        <label><span className="text-sm font-semibold">Trip length</span><select value={duration} onChange={e=>setDuration(e.target.value)} className="mt-1 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3"><option value="">Any length</option><option value="short">1–3 days</option><option value="week">4–7 days</option><option value="long">8+ days</option></select></label>
      </div>
    </section>
    <div className="my-5 flex min-h-11 items-center justify-between"><p role="status" className="text-sm font-semibold text-slate-600">{matches.length} {matches.length === 1 ? "itinerary" : "itineraries"}</p>{(query||country||duration)&&<button type="button" onClick={()=>{setQuery("");setCountry("");setDuration("");}} className="min-h-11 text-sm font-semibold underline">Clear filters</button>}</div>
    {matches.length ? <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{matches.map(t=><li key={t.href}><Link href={t.href} className="group flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:border-[var(--accent-fill)] hover:shadow-md"><div className="relative flex h-40 items-end justify-between gap-2 overflow-hidden bg-gradient-to-br from-[#e7ebf5] to-[var(--accent-tint)] p-4">{t.photo && <><Image src={t.photo.src} alt={t.photo.alt} fill sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw" unoptimized className="object-cover"/><span className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent"/></>}<span className={`relative text-xl font-bold ${t.photo ? "text-white" : ""}`}>{t.city}</span><span className="relative shrink-0 rounded-full bg-white px-3 py-1 text-xs font-semibold">{t.days} days · {Math.max(0, t.days - 1)} nights</span></div><div className="flex flex-1 flex-col p-5"><p className="text-xs font-semibold text-[var(--accent-text)]">{t.country}</p><h2 className="mt-1 text-lg font-bold">{t.title}</h2><p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">{t.summary}</p><span className="mt-4 text-sm font-semibold">Use this itinerary →</span></div></Link></li>)}</ul> : <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center"><h2 className="text-lg font-bold">No matching itineraries</h2><p className="mt-2 text-sm text-slate-600">Try a different destination or clear your filters.</p><Link href="/itinerary" className="mt-4 inline-flex min-h-11 items-center font-semibold">Build your own itinerary →</Link></div>}
  </>;
}
