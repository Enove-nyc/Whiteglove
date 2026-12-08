/**
 * The sitemap for whitegloveitineraries.com — this domain's public pages only.
 *
 * lib/site-map.ts is shared with the kosher guide and builds 822 entries
 * (city guides, bulk destinations, kevarim, a Shabbos scan over every
 * destination) at module load. The itineraries sitemap then threw 801 of
 * them away. Loading that module alone takes well over the free Worker's
 * 10 ms CPU cap, which is why /sitemap.xml was returning Cloudflare 1102.
 *
 * This helper builds the same ~21 URLs from the hand-written static list,
 * the Find pages, and the sample itineraries, and never imports the guide
 * catalogs.
 */

import { SAMPLE_ITINERARIES } from "@/data/sample-itineraries";
import { GUIDE_ONLY_PREFIXES } from "@/lib/guide-path-prefixes";
import { isPrivatePath } from "@/lib/private-paths";
import { isPublicPage } from "@/lib/public-access";
import { FIND_PAGE_SLUGS, STATIC_PAGES, type SitemapEntry } from "@/lib/site-map-entries";

/** True when this path sits under a kosher-guide prefix (not a city-guide slug). */
function isGuidePrefix(pathname: string): boolean {
  return GUIDE_ONLY_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/**
 * This domain's public sitemap entries, in the same order the previous
 * filter of publicPaths() produced, without reading the database or
 * scanning the guide.
 */
export function itinerariesPublicPaths(): SitemapEntry[] {
  const entries: SitemapEntry[] = [
    ...STATIC_PAGES,
    ...FIND_PAGE_SLUGS.map((slug) => ({
      path: `/find/${slug}`,
      priority: 0.6,
      changeFrequency: "monthly" as const,
    })),
    ...SAMPLE_ITINERARIES.map((sample) => ({
      path: `/sample-itineraries/${sample.slug}`,
      priority: 0.7,
      changeFrequency: "monthly" as const,
    })),
  ];
  const seen = new Set<string>();
  return entries.filter((entry) => {
    if (seen.has(entry.path) || isPrivatePath(entry.path) || isGuidePrefix(entry.path) || !isPublicPage(entry.path)) {
      return false;
    }
    seen.add(entry.path);
    return true;
  });
}
