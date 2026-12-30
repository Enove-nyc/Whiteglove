"use client";

import { useEffect, useState } from "react";
import { nextTripFor, tripUpdates, type TripUpdate } from "@/lib/trip-updates";
import type { TripAlert } from "@/data/trip-alerts";
import { describeIdentity, isPhoneIdentity } from "@/lib/identity";
import BusinessBrandPanel from "@/components/BusinessBrandPanel";
import CompanionSettings from "@/components/companion/CompanionSettings";
import { emptyBrand } from "@/lib/business-brand";
import { mayBrandOwnItinerary, mayUseCompanionApp } from "@/lib/account-limits";
import type { AccountPlan } from "@/lib/account-plans";
import { LinkButton } from "@/components/ui/Button";
import { ACCOUNT_SHELL_COPY, changesOnPrefix, detectClientLang, localizeTripUpdateText, yourTripFallback } from "@/lib/ui-i18n";

export const ACCOUNT_LIVE_EVENT = "wgi-account-live";

export type AccountLiveDetail = {
  name?: string;
  email: string;
  phone?: string;
  avatarMediaId?: string;
  plan: AccountPlan;
  tripCount: number;
  verifiedAt?: string;
};

type MeResponse = {
  signedIn?: boolean;
  sessionEmail?: string | null;
  account?: {
    email?: string;
    name?: string;
    phone?: string;
    verifiedAt?: string;
    avatarMediaId?: string;
  } | null;
  data?: { trips?: Array<{ id: string; name: string; alerts?: TripAlert[]; itinerary?: { startDate?: string; endDate?: string; activities?: Array<{ country?: string }> } }>; activeTripId?: string; itinerary?: { title?: string; startDate?: string; endDate?: string; activities?: Array<{ country?: string }> }; updatedAt?: string } | null;
  plan?: AccountPlan;
};


function tripsOf(data: NonNullable<MeResponse["data"]>) {
  const existing = data.trips?.filter((trip) => trip && trip.id) ?? [];
  if (existing.length) return existing;
  const itinerary = data.itinerary ?? {};
  return [{ id: "current", name: itinerary.title?.trim() || "My trip", itinerary, alerts: [] as TripAlert[] }];
}

const TONES: Record<TripUpdate["tone"], string> = {
  ok: "border-emerald-600",
  caution: "border-amber-500",
  warn: "border-orange-600",
  danger: "border-red-600",
  unknown: "border-[var(--gold)]",
};

function displayNameOf(name: string | undefined, identity: string): string {
  return name || (isPhoneIdentity(identity) ? describeIdentity(identity) : identity.split("@")[0]) || "Traveler";
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
  return letters || "?";
}

export default function AccountShellLive() {
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const res = await fetch("/api/account/me", { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) return;
      const me = (await res.json()) as MeResponse;
      if (cancelled || !me.signedIn) return;
      const email = me.account?.email || me.sessionEmail || "";
      const lang = detectClientLang();
      const copy = ACCOUNT_SHELL_COPY[lang];
      const name = displayNameOf(me.account?.name, email) || copy.travelerFallback;
      const heading = document.querySelector(".wg-account h1");
      if (heading) heading.textContent = copy.welcome(name);
      const signed = heading?.parentElement?.querySelector("p.mt-3");
      if (signed) {
        signed.textContent = copy.signedInAs(describeIdentity(email), Boolean(me.account && !me.account.verifiedAt));
      }
      const avatar = document.querySelector('.wg-account [role="img"]');
      if (avatar) {
        avatar.setAttribute("aria-label", name);
        avatar.setAttribute("title", name);
        if (!avatar.querySelector("img")) avatar.textContent = initialsOf(name);
      }
      const data = me.data ?? {};
      const trips = tripsOf(data);
      const detail: AccountLiveDetail = {
        name: me.account?.name,
        email,
        phone: me.account?.phone,
        avatarMediaId: me.account?.avatarMediaId,
        plan: me.plan ?? "free",
        tripCount: trips.length,
        verifiedAt: me.account?.verifiedAt,
      };
      window.dispatchEvent(new CustomEvent(ACCOUNT_LIVE_EVENT, { detail }));

      const today = new Date().toISOString().slice(0, 10);
      const next = nextTripFor(trips.map((trip) => ({
        ...trip,
        startDate: trip.itinerary?.startDate ?? "",
        endDate: trip.itinerary?.endDate ?? "",
      })), today);
      const slot = document.getElementById("account-updates-slot");
      if (!slot || !next) return;
      const alerts = ((next as { alerts?: TripAlert[] }).alerts ?? []) as TripAlert[];
      let advisories = null;
      try {
        const feed = await fetch("/api/travel/advisories", { cache: "no-store" });
        const body = await feed.json() as { available?: boolean; advisories?: unknown };
        if (body.available && Array.isArray(body.advisories)) {
          const { tripAdvisories } = await import("@/lib/trip-advisories");
          const stops = (next.itinerary?.activities ?? []).map((activity) => ({
            country: activity.country,
          }));
          advisories = tripAdvisories(stops as never, body.advisories as never);
        }
      } catch {
        advisories = null;
      }
      const updates = tripUpdates({ alerts, advisories, tripHref: "/command-center" });
      if (!updates.length) return;
      const section = document.createElement("section");
      section.setAttribute("aria-labelledby", "trip-updates-heading");
      section.className = "mt-10";
      section.lang = lang;
      section.dir = lang === "he" ? "rtl" : "ltr";
      const h2 = document.createElement("h2");
      h2.id = "trip-updates-heading";
      h2.className = "font-[family-name:var(--font-display)] text-2xl text-[var(--navy)]";
      h2.textContent = changesOnPrefix(lang) + (next.name || yourTripFallback(lang));
      const ul = document.createElement("ul");
      ul.className = "mt-4 flex flex-col gap-3";
      for (const update of updates) {
        const li = document.createElement("li");
        li.className = "rounded-lg border-l-4 bg-[#fcfaf6] px-4 py-3 " + TONES[update.tone];
        const label = document.createElement("p");
        label.className = "text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--gold-ink)]";
        label.textContent = localizeTripUpdateText(update.label, lang);
        const title = document.createElement("p");
        title.className = "mt-1 font-semibold leading-6 text-[var(--navy)]";
        title.textContent = localizeTripUpdateText(update.title, lang);
        const detailP = document.createElement("p");
        detailP.className = "mt-0.5 text-sm leading-6 text-stone-600";
        detailP.textContent = localizeTripUpdateText(update.detail, lang);
        li.append(label, title, detailP);
        if (update.href) {
          const a = document.createElement("a");
          a.className = "mt-1 inline-block text-xs font-bold text-[var(--navy)] underline decoration-[var(--gold)] underline-offset-4";
          a.href = update.href;
          a.textContent = update.external ? copy.readSource : copy.seeDetail;
          if (update.external) {
            a.target = "_blank";
            a.rel = "noreferrer noopener";
          }
          li.append(a);
        }
        ul.append(li);
      }
      section.append(h2, ul);
      slot.replaceWith(section);
    })().catch(() => undefined);
    return () => { cancelled = true; };
  }, []);
  return null;
}

export function AccountBusinessPanels() {
  const [plan, setPlan] = useState<AccountPlan>("free");
  const [email, setEmail] = useState("");
  useEffect(() => {
    const onLive = (event: Event) => {
      const detail = (event as CustomEvent<AccountLiveDetail>).detail;
      if (!detail) return;
      setPlan(detail.plan);
      setEmail(detail.email);
    };
    window.addEventListener(ACCOUNT_LIVE_EVENT, onLive);
    return () => window.removeEventListener(ACCOUNT_LIVE_EVENT, onLive);
  }, []);
  const canBrand = mayBrandOwnItinerary(plan);
  const canUseApp = mayUseCompanionApp(plan);
  if (!canBrand && !canUseApp) return null;
  return (
    <>
      {canBrand && <BusinessBrandPanel brand={emptyBrand(email)} siteBrand="itineraries" />}
      {canUseApp && (
        <div className="mt-6 rounded-2xl border border-[var(--gold)]/30 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <span className="font-[family-name:var(--font-display)] text-2xl text-[var(--navy)]">The White Glove app</span>
              <span className="text-sm leading-6 text-stone-600">The trip in your pocket — a day at a time, with a travel wallet kept for when there is no signal. Add it to your home screen.</span>
            </div>
            <LinkButton href="/app">Open the app</LinkButton>
          </div>
          <CompanionSettings />
        </div>
      )}
    </>
  );
}

