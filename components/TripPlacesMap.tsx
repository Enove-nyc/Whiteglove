"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import type { Itinerary, ItineraryDay } from "@/data/itinerary";
import { coordinatesToPoint, placeDirectionsUrl } from "@/data/route-utils";
import type { MapMarker } from "@/lib/map-markers";

const AreaMap = dynamic(() => import("@/components/AreaMap"), {
  ssr: false,
  loading: () => <p className="py-8 text-sm text-stone-600">Loading map…</p>,
});

export default function TripPlacesMap({ itinerary, days, initiallyOpen = false }: { itinerary: Itinerary; days: ItineraryDay[]; initiallyOpen?: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  const [selectedDay, setSelectedDay] = useState("");
  const day = days.find((item) => item.date === selectedDay);
  const places = useMemo(() => {
    const stops = day ? day.activities : itinerary.activities;
    const stays = day ? (day.lodging ? [day.lodging] : []) : itinerary.lodging;
    return [
      ...stops.map((stop) => ({ ...stop, kind: "attraction" as const })),
      ...stays.map((stay) => ({ ...stay, kind: "stay" as const })),
    ];
  }, [day, itinerary.activities, itinerary.lodging]);

  const markers = useMemo<MapMarker[]>(() => places.flatMap((place) => {
    const point = coordinatesToPoint(place.coordinates);
    if (!point || Math.abs(point.lat) > 90 || Math.abs(point.lng) > 180) return [];
    return [{ id: `${place.kind}-${place.id}`, name: place.name, kind: place.kind, ...point }];
  }), [places]);

  return (
    <section aria-labelledby="trip-map-heading" className="rounded-xl border border-[var(--gold-light)] bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="trip-map-heading" className="font-[family-name:var(--font-display)] text-xl font-semibold text-[var(--navy)]">Trip map</h2>
        <button type="button" aria-expanded={open} aria-controls="trip-map-content" onClick={() => setOpen(!open)} className="min-h-11 rounded-lg border border-[var(--gold-light)] px-4 text-sm font-semibold text-[var(--navy)]">
          {open ? "Hide map" : "View map"}
        </button>
      </div>
      {open && (
        <div id="trip-map-content" className="mt-3 space-y-3">
          <label className="block max-w-xs text-sm font-semibold text-[var(--navy)]">
            Show places
            <select value={day?.date ?? ""} onChange={(event) => setSelectedDay(event.target.value)} className="mt-1 block min-h-11 w-full rounded-lg border bg-white px-3">
              <option value="">Whole trip</option>
              {days.map((item) => <option value={item.date} key={item.date}>Day {item.index + 1} — {item.label}</option>)}
            </select>
          </label>
          {markers.length > 0 ? (
            <AreaMap key={day?.date ?? "all"} center={null} centerName={null} markers={markers} height={340} loadKosher={false} tripOnly />
          ) : <p className="text-sm text-stone-600">Add a hotel or activity with a location to see it on the map.</p>}
          {places.length > 0 && (
            <ul className="divide-y divide-[var(--gold-light)] text-sm">
              {places.map((place) => (
                <li key={`${place.kind}-${place.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>{place.name}</span>
                  {(place.address || place.coordinates) && <a href={placeDirectionsUrl(place.address, place.coordinates)} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-semibold text-[var(--navy)] underline">Directions</a>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
