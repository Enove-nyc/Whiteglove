import type { MetadataRoute } from "next";
import { BRAND_ORIGIN, configuredBrand } from "@/lib/site-brand-core";
import { itinerariesPublicPaths } from "@/lib/itineraries-site-map";
import type { SitemapEntry } from "@/lib/site-map-entries";

/**
 * A sitemap that fits in the free Worker's CPU budget.
 *
 * THIS USED TO CALL publicPaths() AND READ THE DATABASE ON EVERY REQUEST.
 * Reading the request host made the route dynamic,
 * and publicPaths() loads the whole kosher guide (822 URLs) only to discard
 * 801 of them on this domain. That work alone exceeded the 10 ms CPU cap,
 * so crawlers were handed Cloudflare error 1102 instead of a URL list.
 *
 * The itineraries deployment is known at build time (NEXT_PUBLIC_SITE_BRAND,
 * or this site when the variable is unset). It builds only this domain's
 * public URLs and can be served from a static, revalidated snapshot.
 * Page-specific modification dates are still omitted until each page has
 * a real edit date: a single deploy-wide stamp would tell a crawler that
 * every page changed, which is the misleading freshness signal
 * docs/scans-2026-08-27.md already warned about.
 *
 * The kosher branch is kept behind a dynamic import so a kosher build still
 * has a full sitemap, and so this module never loads the guide catalogs
 * when it is serving itineraries.
 */
export const dynamic = "force-static";
export const revalidate = 86_400;

function toSitemap(origin: URL, entries: SitemapEntry[]): MetadataRoute.Sitemap {
  return entries.map(({ path, priority, changeFrequency }) => ({
    url: new URL(path, origin).toString(),
    changeFrequency,
    priority,
  }));
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const brand = configuredBrand() ?? "itineraries";
  if (brand === "itineraries") {
    return toSitemap(new URL(BRAND_ORIGIN.itineraries), itinerariesPublicPaths());
  }

  const { publicPaths } = await import("@/lib/site-map");
  const { getVacationDestinations } = await import("@/lib/vacation-destinations-view");
  const { isGuidePath } = await import("@/lib/guide-paths");
  const { isPublicPage, isKosherDiscoveryPage, isItineraryTemplateCatalogue } = await import("@/lib/public-access");
  return toSitemap(
    new URL(BRAND_ORIGIN.kosher),
    publicPaths(await getVacationDestinations()).filter(
      ({ path }) =>
        path !== "/android-beta" &&
        !isItineraryTemplateCatalogue(path) &&
        ((isGuidePath(path) && !path.startsWith("/alerts")) || isKosherDiscoveryPage(path) || isPublicPage(path)),
    ),
  );
}
