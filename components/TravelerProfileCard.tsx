"use client";

import { useEffect, useState } from "react";
import { PASSPORT_COPY, siteDateLang } from "@/lib/site-dates";

type Loyalty = { id: string; program: string; number: string };
type Profile = { name: string; passportExpiry: string; loyalty: Loyalty[]; homeCity: string; homeAirport: string; seat: string; meal: string };

const KEY = "wg-traveler-profile";
const EMPTY: Profile = { name: "", passportExpiry: "", loyalty: [], homeCity: "", homeAirport: "", seat: "no-preference", meal: "no-preference" };

/** Passport check: many countries ask for 6 months left after the trip. */
function passportStatus(expiry: string): { text: string; warn: boolean } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiry)) return null;
  const days = Math.round((Date.parse(expiry + "T00:00:00Z") - Date.now()) / 86400000);
  const lang = typeof document === "undefined" ? "en" : siteDateLang(document.documentElement.lang);
  if (days < 0) return { text: PASSPORT_COPY[lang].expired, warn: true };
  if (days < 183) return { text: PASSPORT_COPY[lang].soon, warn: true };
  return { text: PASSPORT_COPY[lang].valid, warn: false };
}

/** G3: profile, loyalty numbers, passport-expiry check, home city and airport, seat and meal. Saved on the signed-in account, and in this browser for a traveler who joined by code. */
export default function TravelerProfileCard({ initial, localOnly = false }: { initial?: Profile; localOnly?: boolean } = {}) {
  const [profile, setProfile] = useState<Profile>(initial ? { ...EMPTY, ...initial, loyalty: initial.loyalty ?? [] } : EMPTY);
  const [saved, setSaved] = useState(false);
  const [ready, setReady] = useState(Boolean(initial));
  useEffect(() => {
    let local: Profile | null = null;
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) local = { ...EMPTY, ...JSON.parse(raw) };
    } catch { /* storage blocked */ }
    if (local) setProfile(local);
    if (localOnly) { setReady(true); return; }
    void fetch("/api/account/traveler-profile", { credentials: "same-origin", cache: "no-store" }).then(async (res) => {
      if (!res.ok) { setReady(true); return; }
      const data = await res.json() as { profile?: Profile };
      const remote = data.profile;
      if (!remote) { setReady(true); return; }
      const remoteEmpty = !remote.name && !remote.passportExpiry && !(remote.loyalty ?? []).length;
      if (remoteEmpty && local && (local.name || local.passportExpiry || local.loyalty.length)) {
        await fetch("/api/account/traveler-profile", { method: "PUT", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(local) }).catch(() => null);
        setReady(true);
        return;
      }
      setProfile({ ...EMPTY, ...remote, loyalty: remote.loyalty ?? [] });
      setReady(true);
    }).catch(() => setReady(true));
  }, [localOnly]);
  function save(next: Profile) {
    if (!ready) return;
    setProfile(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage blocked */ }
    if (localOnly) { setSaved(true); return; }
    void fetch("/api/account/traveler-profile", { method: "PUT", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(next) })
      .then((res) => { if (res.ok) setSaved(true); })
      .catch(() => null);
  }
  const status = passportStatus(profile.passportExpiry);
  const field = "mt-1 w-full min-h-11 border border-[var(--gold-light)] bg-white px-3 py-2 text-sm outline-none focus:border-[var(--gold)]";
  return (
    <section aria-labelledby="account-traveler-profile" className="mt-8" data-testid="traveler-profile">
      <h2 id="account-traveler-profile" className="font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">Traveler profile</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-semibold text-[var(--navy)]">Name
          <input disabled={!ready} className={field} value={profile.name} maxLength={80} autoComplete="name" onChange={(e) => { setSaved(false); setProfile({ ...profile, name: e.target.value }); }} />
        </label>
        <label className="block text-sm font-semibold text-[var(--navy)]">
          <span className="inline-flex items-center gap-2">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2" /><circle cx="12" cy="10" r="3" /><path d="M9 17h6" /></svg>
            Passport expiry
          </span>
          <input disabled={!ready} type="date" className={field} value={profile.passportExpiry} onChange={(e) => { setSaved(false); setProfile({ ...profile, passportExpiry: e.target.value }); }} />
          {status && <span data-testid="passport-status" lang={typeof document === "undefined" ? "en" : siteDateLang(document.documentElement.lang)} dir="auto" className={"mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-semibold " + (status.warn ? "bg-amber-100 text-amber-900" : "bg-[#E3F2E8] text-[#1F5C3C]")}>{status.text}</span>}
        </label>
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-semibold text-[var(--navy)]">Home city
          <input disabled={!ready} className={field} value={profile.homeCity} maxLength={80} autoComplete="address-level2" onChange={(e) => { setSaved(false); setProfile({ ...profile, homeCity: e.target.value }); }} />
        </label>
        <label className="block text-sm font-semibold text-[var(--navy)]">Home airport
          <input disabled={!ready} className={field} value={profile.homeAirport} maxLength={8} autoComplete="off" onChange={(e) => { setSaved(false); setProfile({ ...profile, homeAirport: e.target.value.toUpperCase() }); }} />
        </label>
        <label className="block text-sm font-semibold text-[var(--navy)]">Seat
          <select disabled={!ready} className={field} value={profile.seat || "no-preference"} onChange={(e) => { setSaved(false); setProfile({ ...profile, seat: e.target.value }); }}>
            <option value="no-preference">No preference</option>
            <option value="window">Window</option>
            <option value="aisle">Aisle</option>
          </select>
        </label>
        <label className="block text-sm font-semibold text-[var(--navy)]">Meal
          <select disabled={!ready} className={field} value={profile.meal || "no-preference"} onChange={(e) => { setSaved(false); setProfile({ ...profile, meal: e.target.value }); }}>
            <option value="no-preference">No preference</option>
            <option value="kosher">Kosher</option>
            <option value="vegetarian">Vegetarian</option>
            <option value="vegan">Vegan</option>
            <option value="halal">Halal</option>
            <option value="gluten-free">Gluten-free</option>
            <option value="child">Child</option>
          </select>
        </label>
      </div>
      <div className="mt-4 space-y-2">
        {profile.loyalty.map((row, i) => (
          <div key={row.id} className="flex flex-wrap items-end gap-2">
            <label className="min-w-0 flex-1 text-xs font-semibold text-[var(--navy)]">Program
              <input className={field} value={row.program} maxLength={60} onChange={(e) => { setSaved(false); setProfile({ ...profile, loyalty: profile.loyalty.map((r, j) => (j === i ? { ...r, program: e.target.value } : r)) }); }} />
            </label>
            <label className="min-w-0 flex-1 text-xs font-semibold text-[var(--navy)]">Number
              <input className={field} value={row.number} maxLength={40} autoComplete="off" onChange={(e) => { setSaved(false); setProfile({ ...profile, loyalty: profile.loyalty.map((r, j) => (j === i ? { ...r, number: e.target.value } : r)) }); }} />
            </label>
            <button type="button" aria-label="Remove loyalty program" title="Remove" onClick={() => save({ ...profile, loyalty: profile.loyalty.filter((_, j) => j !== i) })} className="grid size-11 place-items-center rounded-full border border-[var(--gold-light)] text-[var(--navy)]">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>
            </button>
          </div>
        ))}
        {profile.loyalty.length < 12 && (
          <button type="button" aria-label="Add loyalty program" title="Add loyalty program" onClick={() => { setSaved(false); setProfile({ ...profile, loyalty: [...profile.loyalty, { id: String(Date.now()), program: "", number: "" }] }); }} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--gold-light)] px-4 text-sm font-semibold text-[var(--navy)]">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            Loyalty
          </button>
        )}
      </div>
      <button type="button" disabled={!ready} onClick={() => save(profile)} className="mt-4 inline-flex min-h-11 items-center gap-2 bg-[var(--navy)] px-5 text-sm font-bold uppercase tracking-[0.12em] text-white">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
        {saved ? "Saved" : "Save"}
      </button>
    </section>
  );
}
