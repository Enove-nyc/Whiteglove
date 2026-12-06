/**
 * Every address on this site that a search engine should know about.
 *
 * THERE WAS NO SITEMAP AND NO robots.txt. Both addresses returned the "Destination
 * not found" page, because `/robots.txt` and `/sitemap.xml` fell through to the
 * `[city]` route and were treated as towns. So Google had no list of the three
 * hundred-odd towns, batei hachaim, tzaddikim and guides on here, and no
 * instruction about where not to go. Every one of them had to be stumbled
 * across.
 *
 * THE ONE RULE THIS FILE EXISTS TO KEEP: **nothing here may be a page that says
 * noindex.** A sitemap that submits a page the page itself refuses is not a
 * small mistake — Google reports it as an error against the whole site, and the
 * two are impossible to reconcile from the outside. So the private addresses are
 * named once, below, and both the sitemap and robots.txt read that same list.
 * A test walks the app directory and fails if a page starts refusing indexing
 * without being added here.
 *
 * PRIORITIES ARE A HINT AND NOTHING MORE. Google has said for years that it
 * largely ignores them. They are set so the ordering is at least honest — the
 * front page above a town, a town above a legal page — rather than every page
 * claiming to be the most important one on the site.
 */

import { isPrivatePath } from "@/lib/private-paths";
import { SAMPLE_ITINERARIES } from "@/data/sample-itineraries";
import { cemeteries } from "@/data/cemeteries";
import { cityGuides } from "@/data/destinations-detailed";
import { bulkDestinations } from "@/data/destinations-bulk";
import { getDestinationRecord } from "@/data/destination-database";
import { vacationDestinations } from "@/data/vacation-destinations";
import { heritageTownHref, vacationDestinationHref } from "@/lib/route-migration";
import { allTzaddikim } from "@/lib/tzaddikim";
import { samePlaceName } from "@/data/shabbos-mode";
import { kosherEateries } from "@/data/kosher-eateries";
import { listEruvin } from "@/lib/eruvin";
import { zmanimPlaces } from "@/lib/zmanim-places";

/**
 * Addresses no search engine should index or list.
 *
 * Three kinds, and they are here for three different reasons:
 *  - **somebody's own** (`/account`, `/itinerary`, `/my-route`, `/i/`) — private
 *    by nature, and the pages already say noindex. `/plan` is NOT one of these:
 *    it is the visitor planning their own trip, a public self-service front
 *    door, so it stays crawlable and in the sitemap. Only building and saving a
 *    trip (`/itinerary`, `/my-route`) is signed-in only;
 *  - **the way in** (`/admin`, `/login`, `/access`) — no value in a search
 *    result, and an admin door in an index is an invitation;
 *  - **machinery** (`/api`, `/version`, `/embed`) — not pages a person should
 *    land on from search. `/embed` holds the partner search forms iframed
 *    from Search booking partners.
 */
export { PRIVATE_PATHS, isPrivatePath } from "@/lib/private-paths";

/**
 * The pages that are not generated from a list — written out, because there is
 * no single place in the app that knows them.
 *
 * `changeFrequency` is the honest answer for each: the directory really does
 * change weekly, and the terms really do not.
 */
const STATIC_PAGES: ReadonlyArray<{ path: string; priority: number; changeFrequency: ChangeFrequency }> = [
  { path: "/", priority: 1, changeFrequency: "weekly" },
  { path: "/plan", priority: 0.9, changeFrequency: "monthly" },
  { path: "/kosher-travel", priority: 0.8, changeFrequency: "monthly" },
  // The reference page for the words the site uses — moved off the hub.
  { path: "/kosher-travel/glossary", priority: 0.3, changeFrequency: "yearly" },
  // The heritage section's own landing page. Its contents — the towns, the
  // batei hachaim, the tzaddikim — are listed below as they always were.
  { path: "/heritage", priority: 0.8, changeFrequency: "weekly" },
  { path: "/stops", priority: 0.9, changeFrequency: "weekly" },
  { path: "/cemeteries", priority: 0.9, changeFrequency: "weekly" },
  { path: "/tzaddikim", priority: 0.9, changeFrequency: "weekly" },
  { path: "/directory", priority: 0.8, changeFrequency: "weekly" },
  { path: "/map", priority: 0.7, changeFrequency: "weekly" },
  { path: "/kosher", priority: 0.8, changeFrequency: "weekly" },
  { path: "/hotels", priority: 0.7, changeFrequency: "weekly" },
  { path: "/things-to-do", priority: 0.7, changeFrequency: "weekly" },
  { path: "/travel-guide", priority: 0.8, changeFrequency: "monthly" },
  // /getaways is gone and redirects here (next.config.ts). A redirecting
  // address must not be in the sitemap — Google reports that as an error
  // against the site, the same way a noindexed one is.
  { path: "/destinations", priority: 0.9, changeFrequency: "weekly" },
  // How the four labels on every practical detail are decided. Indexed
  // deliberately: it is the page that makes the rest of the site checkable.
  { path: "/hechsherim", priority: 0.6, changeFrequency: "monthly" },
  { path: "/verification", priority: 0.5, changeFrequency: "yearly" },
  { path: "/sample-itinerary", priority: 0.7, changeFrequency: "yearly" },
  { path: "/sample-itineraries", priority: 0.7, changeFrequency: "monthly" },
  { path: "/android-beta", priority: 0.6, changeFrequency: "monthly" },
  { path: "/transfers", priority: 0.5, changeFrequency: "monthly" },
  { path: "/esim", priority: 0.5, changeFrequency: "monthly" },
  { path: "/travel-insurance", priority: 0.5, changeFrequency: "monthly" },
  { path: "/travel-gear", priority: 0.5, changeFrequency: "monthly" },
  // Near where you are staying. Nothing about it is per-destination, so it is
  // one static entry rather than one per place.
  { path: "/near", priority: 0.7, changeFrequency: "monthly" },
  // What the planner costs — the page a visitor could not reach without an
  // account, so the one most worth being findable.
  { path: "/pricing", priority: 0.8, changeFrequency: "monthly" },
  { path: "/mikvaos", priority: 0.6, changeFrequency: "monthly" },
  { path: "/shuls", priority: 0.6, changeFrequency: "monthly" },
  { path: "/eruvin", priority: 0.5, changeFrequency: "monthly" },
  { path: "/zmanim", priority: 0.5, changeFrequency: "monthly" },
  // A first-class Kosher-nav finder, and the terminal of the /chabad-europe
  // redirect — so the target of a live redirect was never itself listed.
  { path: "/chabad-directory", priority: 0.6, changeFrequency: "monthly" },
  // Public and indexable (AGENTS.md), linked from the footer and Travel gear.
  { path: "/packing", priority: 0.5, changeFrequency: "monthly" },
  // The acknowledgements page, linked site-wide from the footer.
  { path: "/sources", priority: 0.3, changeFrequency: "monthly" },
  // Who is behind the site. Indexed for the same reason /verification is: it
  // is one of the two pages a cautious person reads before trusting the rest.
  { path: "/about", priority: 0.6, changeFrequency: "monthly" },
  { path: "/contact", priority: 0.6, changeFrequency: "yearly" },
  { path: "/privacy", priority: 0.2, changeFrequency: "yearly" },
  { path: "/pricing", priority: 0.8, changeFrequency: "monthly" },
  { path: "/terms", priority: 0.2, changeFrequency: "yearly" },
] as const;

export type ChangeFrequency = "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";

export type SitemapEntry = {
  path: string;
  priority: number;
  changeFrequency: ChangeFrequency;
};

/**
 * Every public address, in one list.
 *
 * Built from the SAME sources the pages themselves are built from —
 * `generateStaticParams` on each route reads these exact lists — so a town that
 * exists has a line here by construction, and one that is removed loses it
 * without anybody remembering to.
 */

/**
 * Whether /shabbos/<slug> will render anything at all.
 *
 * Times need coordinates; the sections need listings. With neither, the page
 * is a heading and a pointer elsewhere, which is fine to reach by a link and
 * not worth offering a crawler — see the note on the heritage towns above for
 * why an empty page in a sitemap costs the whole domain.
 *
 * Deliberately reads only the flat files. Shuls and mikvaos come from the
 * database, and they can only ADD to a page, so a destination judged worth
 * listing here is still worth it once they load.
 */
function shabbosPageHasSomething(slug: string): boolean {
  const destination = vacationDestinations.find((entry) => entry.slug === slug);
  if (!destination) return false;
  const inPlace = (city: string, country: string) =>
    samePlaceName(country, destination.country) && destination.cities.some((name) => samePlaceName(name, city));
  if (zmanimPlaces().some((place) => inPlace(place.city, place.country))) return true;
  if (listEruvin().some((eruv) => inPlace(eruv.city, eruv.country))) return true;
  return kosherEateries.some((eatery) => inPlace(eatery.city, eatery.country));
}

export function publicPaths(
  /**
   * The merged destination list, when the caller has read it. Defaults to the
   * built-in list so that anything calling this outside a request — a test,
   * a script — still gets a complete sitemap without touching the database.
   */
  destinations: readonly { slug: string }[] = vacationDestinations,
): SitemapEntry[] {
  const entries: SitemapEntry[] = [...STATIC_PAGES];

  // One search per page (app/find/[slug]).
  for (const slug of ["flights", "hotels", "car-rentals", "things-to-do"]) {
    entries.push({ path: `/find/${slug}`, priority: 0.6, changeFrequency: "monthly" });
  }
  // The public sample itineraries (data/sample-itineraries.ts).
  for (const sample of SAMPLE_ITINERARIES) {
    entries.push({ path: `/sample-itineraries/${sample.slug}`, priority: 0.7, changeFrequency: "monthly" });
  }

  // The detailed city guides live at the root: /uman, /lizhensk. Deliberately,
  // because that is what somebody types. Lizhensk is in this loop now rather
  // than hardcoded above it under a second spelling.
  for (const guide of cityGuides) {
    entries.push({ path: `/${guide.slug}`, priority: 0.8, changeFrequency: "monthly" });
  }
  // ONLY THE TOWNS THAT HAVE SOMETHING ON THEM. All hundred and nine of these
  // were listed here, and not one of them rendered a kever, a listing or a
  // sentence — the records exist, the content has not been written yet. A
  // sitemap is a claim that a page is worth fetching, and a hundred and nine
  // near-identical empty pages under one domain is the claim a search engine
  // punishes the whole site for. They stay reachable and stay linked from
  // /heritage and /stops; they are simply not advertised until they say
  // something. The page itself noindexes on the same condition, so the two
  // signals can never disagree.
  for (const place of bulkDestinations) {
    const hasContent = Boolean(getDestinationRecord(place.slug)?.cemeteries.length) || Boolean(place.summary);
    if (!hasContent) continue;
    entries.push({ path: heritageTownHref(place.slug), priority: 0.6, changeFrequency: "monthly" });
  }
  for (const cemetery of cemeteries) {
    entries.push({ path: `/cemeteries/${cemetery.slug}`, priority: 0.7, changeFrequency: "monthly" });
  }
  for (const destination of destinations) {
    entries.push({ path: vacationDestinationHref(destination.slug), priority: 0.8, changeFrequency: "monthly" });
    // Shabbos in that place, on its own page — but only where the page will
    // have something on it, the same rule the heritage towns above follow. A
    // destination with no listings AND no coordinates to compute times from
    // renders an empty page, and an empty page is not worth a crawl. Weekly,
    // because the times on it are this week's: a monthly hint would leave a
    // crawler holding a candle-lighting time from four weeks ago.
    if (shabbosPageHasSomething(destination.slug)) {
      entries.push({ path: `/shabbos/${destination.slug}`, priority: 0.7, changeFrequency: "weekly" });
    }
  }
  for (const tzaddik of allTzaddikim()) {
    entries.push({ path: `/tzaddikim/${tzaddik.slug}`, priority: 0.7, changeFrequency: "monthly" });
  }

  // A guide and a bulk destination can share a slug — the detailed one wins on
  // the site, and two <loc> lines for one address is a duplicate either way.
  const seen = new Set<string>();
  return entries.filter((entry) => {
    if (seen.has(entry.path) || isPrivatePath(entry.path)) return false;
    seen.add(entry.path);
    return true;
  });
}
