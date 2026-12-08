/**
 * The hand-written sitemap entries shared by every brand, plus the types the
 * sitemap helpers use. Kept in its own module so the itineraries sitemap can
 * be built without loading the kosher guide catalogs (city guides, kevarim,
 * destinations) — importing lib/site-map.ts pulls those in at module scope
 * and already exceeds the free Worker CPU budget.
 */

export type ChangeFrequency = "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";

export type SitemapEntry = {
  path: string;
  priority: number;
  changeFrequency: ChangeFrequency;
};

export const STATIC_PAGES: ReadonlyArray<{ path: string; priority: number; changeFrequency: ChangeFrequency }> = [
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

/** One search page per booking type (app/find/[slug]). */
export const FIND_PAGE_SLUGS = ["flights", "hotels", "car-rentals", "things-to-do"] as const;
