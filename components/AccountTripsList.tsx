"use client";

import { useEffect, useState } from "react";
import { ACCOUNT_SHELL_COPY, detectClientLang, type UiLang } from "@/lib/ui-i18n";

type TripLink = { key: string; title: string; href: string };

export default function AccountTripsList() {
  const [trips, setTrips] = useState<TripLink[] | null>(null);
  const [lang, setLang] = useState<UiLang>("en");
  useEffect(() => {
    setLang(detectClientLang());
    let live = true;
    Promise.all([
      fetch("/api/account/trips", { cache: "no-store" }).then((res) => res.ok ? res.json() : { trips: [] }).catch(() => ({ trips: [] })),
      fetch("/api/account/shared-with-me", { cache: "no-store" }).then((res) => res.ok ? res.json() : { invites: [] }).catch(() => ({ invites: [] })),
    ]).then(([owned, shared]) => {
      if (!live) return;
      const mine = Array.isArray(owned?.trips) ? owned.trips : [];
      const invites = Array.isArray(shared?.invites) ? shared.invites : Array.isArray(shared?.trips) ? shared.trips : [];
      const list: TripLink[] = [];
      for (const trip of mine) {
        if (!trip?.id) continue;
        list.push({ key: "own-" + trip.id, title: trip.name || trip.itinerary?.title || "Trip", href: "/itinerary?trip=" + encodeURIComponent(trip.id) });
      }
      for (const invite of invites) {
        if (!invite?.shareId) continue;
        list.push({ key: "shared-" + invite.shareId, title: invite.title || "Shared trip", href: "/t/" + encodeURIComponent(invite.shareId) + "/app" });
      }
      setTrips(list);
    });
    return () => { live = false; };
  }, []);
  if (!trips) return null;
  const copy = ACCOUNT_SHELL_COPY[lang];
  return (
    <section aria-labelledby="account-all-trips" lang={lang} dir={lang === "he" ? "rtl" : "ltr"} className="mt-6 border border-[var(--gold-light)] bg-white p-5" data-testid="account-all-trips">
      <h2 id="account-all-trips" className="font-[family-name:var(--font-display)] text-2xl text-[var(--navy)]">{copy.yourTrips}</h2>
      {trips.length === 0 ? <p className="mt-2 text-sm text-stone-600">{copy.noTripsYet}</p> : (
        <ul className="mt-3 space-y-2">
          {trips.map((trip) => (
            <li key={trip.key}>
              <a href={trip.href} className="flex min-h-11 items-center justify-between gap-3 font-semibold text-[var(--navy)] underline">{trip.title}</a>
            </li>
          ))}
        </ul>
      )}
      <a href="/app?enter=1" className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold underline">{copy.openApp}</a>
    </section>
  );
}
