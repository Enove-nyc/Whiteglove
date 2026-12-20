import { notFound } from "next/navigation";
import FindTravelPage from "@/components/FindTravelPage";
import type { TravelTab } from "@/lib/travel-tabs";
import { pageMetadata } from "@/lib/seo";
import { BRAND_NAME, type SiteBrand } from "@/lib/site-brand-core";

/**
 * One search on its own page (owner, 20 November 2026: on a phone "everything
 * by Find Travel with a separate page", not tabs). The home page lists these on
 * a phone and the Find travel menu opens them; on a computer the home page
 * still carries all of them as tabs. Transfers, eSIMs and Travel insurance keep
 * the pages they already had (/transfers, /esim, /travel-insurance).
 */
export const FIND_PAGES: Record<string, { tab: TravelTab; title: string; lead: string }> = {
  flights: { tab: "flights", title: "Flights", lead: "Compare airlines and fares, then book with our travel partner." },
  hotels: { tab: "hotels", title: "Hotels", lead: "Hotels, apartments and guesthouses, compared across booking sites." },
  "car-rentals": { tab: "cars", title: "Car rentals", lead: "Compare rental companies, with a different drop-off place if you need one." },
  "things-to-do": { tab: "activities", title: "Things to do", lead: "Tours, tickets and day trips for wherever you are going." },
};

export function findSlugs() {
  return Object.keys(FIND_PAGES);
}

export function findMetadata(slug: string, brand: SiteBrand) {
  const page = FIND_PAGES[slug];
  if (!page) return {};
  return pageMetadata({
    title: `${page.title} | ${BRAND_NAME[brand]}`,
    description: page.lead,
    path: `/find/${slug}`,
    brand,
  });
}

export default function FindView({ slug, prefill = {} }: { slug: string; prefill?: { from?: string; to?: string; depart?: string; ret?: string; destination?: string } }) {
  const page = FIND_PAGES[slug];
  if (!page) notFound();
  return <FindTravelPage tab={page.tab} title={page.title} path={`/find/${slug}`} prefill={prefill} />;
}
