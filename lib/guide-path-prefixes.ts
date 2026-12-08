/**
 * Path prefixes that belong to the kosher guide, not the itineraries product.
 *
 * Kept in its own module so the itineraries sitemap can tell a guide path
 * from one of its own without loading the city-guide catalog
 * (lib/guide-paths.ts reads that list at module scope).
 */
export const GUIDE_ONLY_PREFIXES = [
  "/destinations",
  "/map",
  "/kosher",
  "/kosher-travel",
  "/shuls",
  "/mikvaos",
  "/eruvin",
  "/zmanim",
  "/tzaddikim",
  "/cemeteries",
  "/hechsherim",
  "/heritage",
  "/hotels",
  "/things-to-do",
  "/transfers",
  "/travel-insurance",
  "/travel-gear",
  "/directory",
  // The kevarim-towns directory. Guide content that was never on this list,
  // so it answered 200 on the itineraries domain with a Kosher Travel title.
  "/stops",
  "/esim",
  "/travel-guide",
  "/sources",
  "/verification",
  "/submit",
  "/alerts",
  "/case-studies",
  "/info",
  // A destination's Shabbos page. Kosher content under a prefix nobody had
  // added, so /shabbos/rome answered 404 on this domain rather than going to
  // the site that holds it.
  "/shabbos",
] as const;
