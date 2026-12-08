import { toCanonicalAdminPath } from "@/lib/admin-host";

/**
 * The admin menu is seven items. A section lists its own few links only while
 * you are inside it. Screens that stay reachable by URL, but not from this
 * menu, live on `catalog` and on the parent page.
 */

export type AdminLink = {
  href: string;
  label: string;
  blurb: string;
  keywords?: string;
  /** Heading on the parent page. Not a sidebar row. */
  group?: string;
};

export type AdminSection = {
  href: string;
  label: string;
  blurb: string;
  icon: string;
  keywords?: string;
  /** Shown in the sidebar only while this section is open. */
  children?: AdminLink[];
  /** Kept off the sidebar. The parent page lists them. Search can still find them. */
  catalog?: AdminLink[];
};

const SETTINGS_CATALOG: AdminLink[] = [
  {
    href: "/admin/travel",
    label: "Travel providers",
    blurb: "Who supplies flights, hotels and cars.",
    keywords: "provider providers routestack stay22 travelpayouts car rental hire partners",
    group: "Partners",
  },
  {
    href: "/admin/settings/earnings",
    label: "Earnings",
    blurb: "Searches, partners and placements.",
    keywords: "earnings partners placements travel essentials insurance esim transfer tours referral",
    group: "Partners",
  },
  {
    href: "/admin/settings/travel-gear",
    label: "Travel gear",
    blurb: "The Amazon shelf.",
    keywords: "amazon gear blech hotplate shelf products",
    group: "Partners",
  },
  {
    href: "/admin/settings/words",
    label: "Words",
    blurb: "Headline, contact line and footer.",
    keywords: "headline contact line footer wording copy",
    group: "Website text",
  },
  {
    href: "/admin/settings/about",
    label: "About",
    blurb: "Optional About page fields.",
    keywords: "about profile",
    group: "Website text",
  },
  {
    href: "/admin/settings/limits",
    label: "Limits",
    blurb: "Saved itinerary limits.",
    keywords: "limits trips print",
    group: "More",
  },
  {
    href: "/admin/settings/plans",
    label: "Plans",
    blurb: "Pro availability and terms.",
    keywords: "plans pro pricing membership",
    group: "More",
  },
  {
    href: "/admin/settings/growth",
    label: "Itinerary growth",
    blurb: "Traffic, templates and customer activity.",
    keywords: "itinerary growth analytics templates visitors",
    group: "More",
  },
  {
    href: "/admin/settings/move-files",
    label: "Move files",
    blurb: "Copy uploads off the old hosts.",
    keywords: "move files uploads railway netlify blobs media",
    group: "More",
  },
];

const ARCHIVE_CATALOG: AdminLink[] = [
  { href: "/admin/imports/needs-review", label: "Needs review", blurb: "One candidate at a time.", keywords: "needs review queue candidate import", group: "Review" },
  { href: "/admin/imports", label: "Bulk imports", blurb: "Source-backed listing candidates.", keywords: "bulk import batch source", group: "Review" },
  { href: "/admin/imports/trello", label: "Trello cards", blurb: "Editorial candidates on the board.", keywords: "trello cards editorial", group: "Review" },
  { href: "/admin/settings/trello", label: "Trello", blurb: "Pictures, listings and reports.", keywords: "trello board pictures listings reports", group: "Review" },
  { href: "/admin/add", label: "Add", blurb: "A cemetery, a tzadik, or a new page.", keywords: "add entry", group: "Review" },
  { href: "/admin/pages", label: "Pages", blurb: "Words and pictures on the old site.", keywords: "pages publish draft", group: "Pages" },
  { href: "/admin/reports", label: "Reports", blurb: "Which empty pages people open.", keywords: "reports empty pages", group: "Pages" },
  { href: "/admin/growth", label: "Growth", blurb: "Searches, clicks and the old site.", keywords: "growth searches clicks conversion", group: "Pages" },
  { href: "/admin/updates", label: "Current updates", blurb: "Dated notices on a destination page.", keywords: "updates notices", group: "Pages" },
  { href: "/admin/seasons", label: "Seasons", blurb: "When the holiday prompts show.", keywords: "seasons pesach sukkos", group: "Pages" },
  { href: "/admin/inventory", label: "Checklist", blurb: "What is still unfinished.", keywords: "checklist inventory", group: "Pages" },
  { href: "/admin/data-health", label: "Data health", blurb: "What the listings are missing.", keywords: "data health missing fields", group: "Pages" },
  { href: "/admin/directory", label: "Directory", blurb: "One list of every entry.", keywords: "directory everything", group: "Directory" },
  { href: "/admin/kevarim", label: "Tzaddikim", blurb: "Who is buried where.", keywords: "kever kevarim tzadik cemetery", group: "Directory" },
  { href: "/admin/shomrim", label: "Shomrim", blurb: "Getting into a cemetery.", keywords: "shomer shomrim phone", group: "Directory" },
  { href: "/admin/destinations", label: "Heritage towns", blurb: "Towns with kevarim in them.", keywords: "heritage towns kevarim", group: "Directory" },
  { href: "/admin/vacation-destinations", label: "Vacation destinations", blurb: "Holiday destinations.", keywords: "vacation destination holiday", group: "Directory" },
  { href: "/admin/directory/attractions", label: "Things to do", blurb: "Attractions already listed.", keywords: "attractions things to do", group: "Directory" },
  { href: "/admin/directory/stays", label: "Where to stay", blurb: "Lodging already listed.", keywords: "stays hotels lodging", group: "Directory" },
  { href: "/admin/kosher-apartments", label: "Kosher apartments", blurb: "Sites and hosts renting apartments.", keywords: "apartments kosher", group: "Directory" },
  { href: "/admin/directory/food", label: "Kosher food", blurb: "Food listings.", keywords: "kosher food", group: "Directory" },
  { href: "/admin/countries", label: "Countries", blurb: "Country notes.", keywords: "countries", group: "Directory" },
  { href: "/admin/airports", label: "Airports", blurb: "Airports offered to flight search.", keywords: "airports", group: "Directory" },
  { href: "/admin/planner", label: "Planner", blurb: "How a day is judged full.", keywords: "planner assumptions", group: "Directory" },
  { href: "/admin/borders", label: "Borders", blurb: "Crossings, hours and notes.", keywords: "borders crossings", group: "Directory" },
  { href: "/admin/hechsherim", label: "Hechsherim", blurb: "Who certifies a kosher place.", keywords: "hechsher kashrus", group: "Directory" },
  { href: "/admin/mikvaos", label: "Mikvaos", blurb: "Mikvah listings.", keywords: "mikvah mikvaos", group: "Directory" },
  { href: "/admin/eruvin", label: "Eruvin", blurb: "Community eruvin.", keywords: "eruv eruvin", group: "Directory" },
  { href: "/admin/shuls", label: "Shuls", blurb: "Shuls that are not part of a town.", keywords: "shul synagogue", group: "Directory" },
  { href: "/admin/heritage-cemeteries", label: "Heritage cemeteries", blurb: "Cemetery locator entries.", keywords: "heritage cemeteries", group: "Directory" },
  { href: "/admin/directory/businesses", label: "Businesses", blurb: "Operators, planners and guides.", keywords: "businesses providers operators", group: "Directory" },
  { href: "/admin/directory-listings", label: "Listings", blurb: "Drivers and agencies in the store.", keywords: "listings drivers agencies", group: "Directory" },
  { href: "/admin/recycle", label: "Deleted", blurb: "Put something back.", keywords: "deleted recycle undo", group: "Directory" },
  { href: "/admin/advertisements", label: "Advertisements", blurb: "Banners and promotions.", keywords: "advertisements ads banners promotions", group: "Promotions" },
];

export const ADMIN_SECTIONS: AdminSection[] = [
  {
    href: "/admin",
    label: "Home",
    blurb: "Departures, reminders and bookings.",
    icon: "◆",
    keywords: "home dashboard overview today",
  },
  {
    href: "/admin/flight-itineraries?view=bookings",
    label: "Bookings",
    blurb: "Booking notes, Duffel and reminders.",
    icon: "▣",
    keywords: "bookings duffel reminders check-in follow-up hotel orders",
    children: [
      { href: "/admin/duffel", label: "Duffel", blurb: "Search and book flights. Admin only.", keywords: "duffel flights tickets" },
      {
        href: "/admin/flight-itineraries?view=bookings#booking-reminders",
        label: "Reminders",
        blurb: "Check-in and follow-up emails.",
        keywords: "reminders check-in follow-up",
      },
    ],
  },
  {
    href: "/admin/accounts",
    label: "Clients",
    blurb: "People you plan for, and their messages.",
    icon: "◎",
    keywords: "clients customers accounts messages users",
    children: [
      { href: "/admin/messages", label: "Messages", blurb: "What people wrote in.", keywords: "messages contact email" },
    ],
  },
  {
    href: "/admin/flight-itineraries",
    label: "Itineraries",
    blurb: "Flight itineraries and the link sent to the client.",
    icon: "✈",
    keywords: "itineraries flights share print client link",
  },
  {
    href: "/admin/team",
    label: "Agents",
    blurb: "Who else can sign in.",
    icon: "⚙",
    keywords: "agents team staff login access",
  },
  {
    href: "/admin/settings",
    label: "Settings",
    blurb: "Access, connections, passwords and money.",
    icon: "⚙",
    keywords:
      "settings access passwords connections security money finances audit website words about limits plans growth earnings partners travel essentials insurance esim amazon gear trello move files",
    children: [
      { href: "/admin/settings/website", label: "Website access", blurb: "Open or close the site.", keywords: "website access lock open closed" },
      { href: "/admin/settings/passwords", label: "Passwords", blurb: "Change the codes.", keywords: "passwords codes" },
      { href: "/admin/settings/connections", label: "Connections", blurb: "Email, maps and the assistant.", keywords: "connections email maps assistant" },
      { href: "/admin/settings/security", label: "Security policy", blurb: "What the load rule blocks.", keywords: "security policy csp" },
      { href: "/admin/finances", label: "Money", blurb: "Expenses and totals.", keywords: "money finances expenses" },
      { href: "/admin/history", label: "Audit log", blurb: "Edits, and how to undo them.", keywords: "audit log history undo" },
    ],
    catalog: SETTINGS_CATALOG,
  },
  {
    href: "/admin/kosher-travel",
    label: "Archive",
    blurb: "The closed Kosher Travel catalog.",
    icon: "▤",
    keywords: "archive kosher travel directory pages kevarim shuls mikvaos listings",
    children: [
      { href: "/admin/imports/needs-review", label: "Needs review", blurb: "One candidate at a time.", keywords: "needs review queue" },
      { href: "/admin/pages", label: "Pages", blurb: "Words and pictures.", keywords: "pages" },
      { href: "/admin/directory", label: "Directory", blurb: "Places and listings.", keywords: "directory" },
    ],
    catalog: ARCHIVE_CATALOG,
  },
];

/** Path without a query or hash, for area checks and folder matching. */
export function adminPathOnly(href: string): string {
  return href.split("#")[0]?.split("?")[0] || href;
}

/**
 * The path as this file writes it, whichever hostname you are on.
 *
 * On the admin hostname the bare path IS the screen — admin.…/settings is
 * Settings — so `usePathname()` gives "/settings" while every href in this
 * file reads "/admin/settings".
 */
export function toAdminPath(pathname: string): string {
  return toCanonicalAdminPath(pathname);
}

/**
 * A link, written for the hostname you are on.
 *
 * On the admin hostname `/admin` is not needed. A query or hash stays.
 */
export function adminHref(href: string, pathname: string): string {
  if (pathname.startsWith("/admin")) return href;
  return href.replace(/^\/admin(?=\/|$|\?|#)/, "") || "/";
}

function sectionByLabel(label: string): AdminSection {
  const found = ADMIN_SECTIONS.find((section) => section.label === label);
  if (!found) return ADMIN_SECTIONS[0];
  return found;
}

function pathAndQuery(pathname: string, search = ""): { here: string; query: string } {
  const withQuery = pathname.includes("?") ? pathname : search ? `${pathname}?${search.replace(/^\?/, "")}` : pathname;
  const noHash = withQuery.split("#")[0] || withQuery;
  const [path, query = ""] = noHash.split("?");
  return { here: path || "/admin", query };
}

export function activeSection(pathname: string, search = ""): AdminSection {
  const { here, query } = pathAndQuery(pathname, search);
  const view = new URLSearchParams(query).get("view");

  if (here === "/admin/duffel" || here.startsWith("/admin/duffel/")) return sectionByLabel("Bookings");
  if (here === "/admin/flight-itineraries" || here.startsWith("/admin/flight-itineraries/")) {
    return sectionByLabel(view === "bookings" ? "Bookings" : "Itineraries");
  }

  let best: { section: AdminSection; length: number } | null = null;
  for (const section of ADMIN_SECTIONS) {
    const places = [section.href, ...(section.children ?? []).map((child) => child.href), ...(section.catalog ?? []).map((item) => item.href)];
    for (const href of places) {
      const base = adminPathOnly(href);
      if (base === "/admin") continue;
      if ((here === base || here.startsWith(`${base}/`)) && (!best || base.length > best.length)) {
        best = { section, length: base.length };
      }
    }
  }
  return best?.section ?? ADMIN_SECTIONS[0];
}

/** Screens inside a section, not including the section’s own front page. */
export function sectionScreens(sectionHref: string): AdminLink[] {
  const section = ADMIN_SECTIONS.find((item) => adminPathOnly(item.href) === adminPathOnly(sectionHref));
  if (!section?.children) return [];
  return section.children.filter((child) => child.href !== section.href);
}

export function sectionCatalog(sectionHref: string): AdminLink[] {
  const section = ADMIN_SECTIONS.find((item) => adminPathOnly(item.href) === adminPathOnly(sectionHref));
  return section?.catalog ?? [];
}

type Destination = { href: string; label: string; blurb: string; section: string; keywords: string };

function remember(out: Destination[], seen: Set<string>, section: AdminSection, item: { href: string; label: string; blurb: string; keywords?: string }) {
  if (seen.has(item.href)) return;
  seen.add(item.href);
  out.push({
    href: item.href,
    label: item.label,
    blurb: item.blurb,
    section: section.label,
    keywords: item.keywords ?? "",
  });
}

/** Sidebar destinations only. Hidden screens are not in this list. */
export function allAdminDestinations(): Destination[] {
  const out: Destination[] = [];
  const seen = new Set<string>();
  for (const section of ADMIN_SECTIONS) {
    if (!seen.has(section.href)) {
      seen.add(section.href);
      out.push({
        href: section.href,
        label: section.label,
        blurb: section.blurb,
        section: section.label,
        keywords: section.keywords ?? "",
      });
    }
    for (const child of sectionScreens(section.href)) {
      if (seen.has(child.href)) continue;
      seen.add(child.href);
      out.push({
        href: child.href,
        label: child.label,
        blurb: child.blurb,
        section: section.label,
        keywords: child.keywords ?? "",
      });
    }
  }
  return out;
}

/**
 * Sidebar destinations plus screens kept off the menu.
 *
 * Search uses this. The sidebar does not.
 */
export function adminSearchDestinations(): Destination[] {
  const out = allAdminDestinations();
  const seen = new Set(out.map((item) => item.href));
  for (const section of ADMIN_SECTIONS) {
    for (const entry of section.catalog ?? []) {
      remember(out, seen, section, entry);
    }
  }
  return out;
}

export type Crumb = { label: string; href?: string };

export function adminBreadcrumbs(pathname: string, search = ""): Crumb[] {
  const canonical = toAdminPath(pathname);
  const { here } = pathAndQuery(canonical, search);
  const section = activeSection(canonical, search);
  const home: Crumb = here === "/admin" ? { label: "Home" } : { label: "Home", href: "/admin" };
  if (here === "/admin") return [home];

  const trail: Crumb[] = [home];
  const sectionBase = adminPathOnly(section.href);
  if (sectionBase !== "/admin") {
    trail.push(sectionBase === here ? { label: section.label } : { label: section.label, href: section.href });
  }

  const places = [...(section.children ?? []), ...(section.catalog ?? [])].map((item) => ({
    ...item,
    base: adminPathOnly(item.href),
  }));
  const child = places
    .filter((item) => item.base !== sectionBase && (here === item.base || here.startsWith(`${item.base}/`)))
    .sort((a, b) => b.base.length - a.base.length)[0];

  if (child) {
    trail.push(child.base === here ? { label: child.label } : { label: child.label, href: child.href });
  }

  const last = trail[trail.length - 1];
  if (last.href !== undefined || trail.length === 1) {
    const tail = here.split("/").filter(Boolean).pop();
    if (tail && tail !== "admin") {
      trail.push({ label: tail.replace(/-/g, " ").replace(/^./, (letter) => letter.toUpperCase()) });
    }
  }
  return trail;
}

/**
 * The small line under the header. The seven section fronts stay blank.
 * A screen below one of them, such as Words, reads Home / Settings / Words.
 */
export function visibleAdminBreadcrumbs(pathname: string, search = ""): Crumb[] | null {
  const crumbs = adminBreadcrumbs(pathname, search);
  return crumbs.length >= 3 ? crumbs : null;
}

/** The label for a path. */
export function adminLabelFor(pathname: string, search = ""): string {
  const crumbs = adminBreadcrumbs(pathname, search);
  return crumbs[crumbs.length - 1]?.label ?? pathname;
}
