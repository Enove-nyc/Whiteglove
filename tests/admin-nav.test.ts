import assert from "node:assert/strict";
import test, { describe } from "node:test";
import { ADMIN_SECTIONS, activeSection, adminHref, adminPathOnly, adminSearchDestinations, allAdminDestinations, sectionCatalog, sectionScreens, toAdminPath } from "../lib/admin-nav";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// THE ADMIN HOSTNAME SERVES BARE PATHS. admin.…/settings is Settings, and the
// whole point of the hostname is that /admin is not needed. Two things broke
// on it, both because the path the browser reports and the paths written in
// lib/admin-nav.ts stopped being the same string:
//
//   1. Every nav link still carried /admin, so signing in at admin.…/ and
//      clicking anything put you back on admin.…/admin/settings.
//   2. activeSection compared "/settings" against "/admin/settings", matched
//      nothing, and left the highlight on Home wherever you actually were.

describe("a path, whichever hostname reported it", () => {
  test("a bare path becomes the canonical one", () => {
    assert.equal(toAdminPath("/settings"), "/admin/settings");
    assert.equal(toAdminPath("/shomrim"), "/admin/shomrim");
    assert.equal(toAdminPath("/"), "/admin");
  });

  test("a path that is already canonical is left alone", () => {
    assert.equal(toAdminPath("/admin"), "/admin");
    assert.equal(toAdminPath("/admin/settings"), "/admin/settings");
  });
});

describe("a link, written for the hostname you are on", () => {
  test("on the main domain the links keep /admin", () => {
    assert.equal(adminHref("/admin/settings", "/admin"), "/admin/settings");
    assert.equal(adminHref("/admin", "/admin/pages"), "/admin");
  });

  test("on the admin hostname they drop it", () => {
    assert.equal(adminHref("/admin/settings", "/"), "/settings");
    assert.equal(adminHref("/admin/pages", "/shomrim"), "/pages");
  });

  test("the dashboard link becomes the root rather than an empty string", () => {
    assert.equal(adminHref("/admin", "/"), "/");
  });
});

describe("the highlight follows you on both hostnames", () => {
  test("a bare path finds its section", () => {
    // This is the one that was broken: every bare path landed on Home.
    assert.equal(activeSection(toAdminPath("/settings")).label, activeSection("/admin/settings").label);
    assert.notEqual(activeSection(toAdminPath("/settings")).label, "Home");
  });

  test("home is Home on both hostnames", () => {
    assert.equal(activeSection(toAdminPath("/")).label, "Home");
    assert.equal(activeSection("/admin").label, "Home");
  });

  test("every section and child resolves from its bare path too", () => {
    for (const destination of allAdminDestinations()) {
      const bare = destination.href.replace(/^\/admin/, "") || "/";
      assert.equal(
        activeSection(toAdminPath(bare)).label,
        activeSection(destination.href).label,
        `${destination.href} resolves differently on the admin hostname`,
      );
    }
  });
});

describe("the nav and the middleware agree about what a screen is", () => {
  test("every nav destination is a real folder under app/admin", () => {
    // The middleware keeps its own list of admin screens, because it cannot
    // read the filesystem at the edge. A screen in the nav that is not a real
    // folder is a link to nowhere.
    const folders = new Set(
      readdirSync(join(process.cwd(), "app", "admin"), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name),
    );
    for (const destination of allAdminDestinations()) {
      const first = adminPathOnly(destination.href).split("/")[2];
      if (!first) continue; // "/admin" itself
      assert.ok(folders.has(first), `${destination.href} has no folder app/admin/${first}`);
    }
  });

  test("every section has somewhere to go and something to say", () => {
    for (const section of ADMIN_SECTIONS) {
      assert.ok(section.href.startsWith("/admin"), `${section.label} is not an admin path`);
      assert.ok(section.label.trim() && section.blurb.trim(), `${section.label} is missing its wording`);
    }
  });

  test("Archive keeps Bulk imports off the sidebar and on the archive page", () => {
    const bulk = sectionCatalog("/admin/kosher-travel").find((item) => item.href === "/admin/imports");
    assert.ok(bulk, "Archive catalog does not list /admin/imports");
    assert.match(bulk.label, /bulk imports/i);
    assert.equal(
      allAdminDestinations().some((destination) => destination.href === "/admin/imports"),
      false,
    );
    assert.ok(adminSearchDestinations().some((destination) => destination.href === "/admin/imports"));
  });
});

/**
 * Every static admin screen must be discoverable — either listed in
 * allAdminDestinations() (left nav + home “Everything you can manage”), or
 * linked from a documented hub. Dynamic detail routes and login are excluded;
 * flow steps that only make sense after a parent screen are allowed when that
 * parent links them.
 */
function listAdminPageRoutes(dir = join(process.cwd(), "app", "admin"), base = "/admin"): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (entry.name.startsWith("[")) continue; // dynamic segments, e.g. imports/[id]
      out.push(...listAdminPageRoutes(join(dir, entry.name), `${base}/${entry.name}`));
    } else if (entry.name === "page.tsx") {
      out.push(base);
    }
  }
  return out;
}

/** Href strings pulled from Link/Card props in a hub page source. */
function hrefsIn(source: string): Set<string> {
  const found = new Set<string>();
  for (const match of source.matchAll(/href=["'](\/admin[^"']*)["']/g)) {
    found.add(match[1].split("?")[0]);
  }
  return found;
}

describe("every static admin page is reachable from nav or a hub", () => {
  test("no hidden screens outside nav, settings overview, or documented flow steps", () => {
    const destinations = new Set(adminSearchDestinations().map((d) => adminPathOnly(d.href)));
    const settingsPage = readFileSync(join(process.cwd(), "app", "admin", "settings", "page.tsx"), "utf8");
    const archivePage = readFileSync(join(process.cwd(), "app", "admin", "kosher-travel", "page.tsx"), "utf8");
    const home = hrefsIn(readFileSync(join(process.cwd(), "app", "admin", "page.tsx"), "utf8"));
    const accounts = hrefsIn(readFileSync(join(process.cwd(), "app", "admin", "accounts", "page.tsx"), "utf8"));
    assert.match(settingsPage, /Partners/);
    assert.match(archivePage, /catalog/);

    // Flow steps: only useful after the parent screen; parent must link them.
    const flowSteps = new Map<string, { parent: string; parentSource: string }>([
      [
        "/admin/duffel/review",
        { parent: "/admin/duffel", parentSource: readFileSync(join(process.cwd(), "app", "admin", "duffel", "page.tsx"), "utf8") },
      ],
    ]);

    const excluded = new Set(["/admin/login"]);

    /**
     * A PAGE THAT ONLY REDIRECTS IS NOT A SCREEN NOBODY CAN REACH.
     *
     * This rule exists because a real admin screen with no way in is invisible
     * work. A file whose whole body is redirect() is the opposite: it is the
     * kept half of a move, there so an old bookmark or the admin's own history
     * still lands somewhere right. Listing it in the navigation would be the
     * actual fault — a menu entry that bounces you somewhere else.
     *
     * Read from the source rather than kept as a list here, so the exemption
     * cannot outlive the redirect it was granted for.
     */
    const onlyRedirects = (route: string): boolean => {
      const file = join(process.cwd(), "app", ...route.split("/").filter(Boolean), "page.tsx");
      const body = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
      return /\bredirect\(/.test(body) && !/return \(/.test(body);
    };

    for (const route of listAdminPageRoutes()) {
      if (excluded.has(route)) continue;
      if (onlyRedirects(route)) continue;

      if (destinations.has(route) || home.has(route) || accounts.has(route)) continue;

      const flow = flowSteps.get(route);
      if (flow) {
        assert.ok(
          destinations.has(flow.parent) || home.has(flow.parent) || accounts.has(flow.parent),
          `${route} parent ${flow.parent} is itself unreachable`,
        );
        assert.ok(
          flow.parentSource.includes(route),
          `${route} is a flow step but ${flow.parent} does not link to it`,
        );
        continue;
      }

      assert.fail(
        `${route} is not in the admin menu, the archive or settings catalog, or a documented flow step`,
      );
    }
  });

  test("the archive catalog lists the directory and pages screens", () => {
    const hrefs = new Set(sectionCatalog("/admin/kosher-travel").map((item) => item.href));
    for (const required of [
      "/admin/imports",
      "/admin/imports/needs-review",
      "/admin/imports/trello",
      "/admin/mikvaos",
      "/admin/countries",
      "/admin/kevarim",
      "/admin/hechsherim",
      "/admin/airports",
      "/admin/planner",
      "/admin/recycle",
      "/admin/directory/attractions",
      "/admin/directory/stays",
      "/admin/directory/food",
      "/admin/reports",
      "/admin/growth",
      "/admin/pages",
    ]) {
      assert.ok(hrefs.has(required), `Archive catalog omits ${required}`);
    }
    assert.match(readFileSync(join(process.cwd(), "app", "admin", "kosher-travel", "page.tsx"), "utf8"), /catalog/);
  });

  test("Settings keeps its own links, View site, and the three groups one click down", () => {
    const settings = readFileSync(join(process.cwd(), "app", "admin", "settings", "page.tsx"), "utf8");
    assert.match(settings, /children/);
    assert.match(settings, /View site/);
    assert.match(settings, /Partners/);
    assert.match(settings, /Website text/);
    assert.match(settings, /More/);
    assert.ok(sectionScreens("/admin/settings").length > 0);
    assert.ok(sectionScreens("/admin/settings").length < 12);
    const kept = new Set(sectionCatalog("/admin/settings").map((item) => item.href));
    for (const href of ["/admin/settings/words", "/admin/settings/about", "/admin/travel", "/admin/settings/limits", "/admin/settings/plans", "/admin/settings/move-files", "/admin/settings/earnings", "/admin/settings/travel-gear", "/admin/settings/growth"]) {
      assert.ok(kept.has(href), `${href} is not in Settings`);
    }
    const archive = new Set(sectionCatalog("/admin/kosher-travel").map((item) => item.href));
    assert.equal(archive.has("/admin/settings/words"), false);
    assert.equal(archive.has("/admin/travel"), false);
  });

  test("home is the four blocks and does not call Duffel", () => {
    const home = readFileSync(join(process.cwd(), "app", "admin", "page.tsx"), "utf8");
    assert.match(home, /Upcoming departures/);
    assert.match(home, /Today&apos;s reminders/);
    assert.match(home, /Recent bookings/);
    assert.doesNotMatch(home, /duffel/i);
    assert.doesNotMatch(home, /Everything you can manage/);
  });

  test("middleware lists every admin folder so the admin host serves it as a bare path", () => {
    const hostList = readFileSync(join(process.cwd(), "lib", "admin-host.ts"), "utf8");
    const folders = readdirSync(join(process.cwd(), "app", "admin"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    for (const folder of folders) {
      assert.ok(
        hostList.includes(`"${folder}"`),
        `ADMIN_HOST_SEGMENTS omits "${folder}", so admin.…/${folder} would leave the admin host`,
      );
    }
  });

  test("a section shows its own links only while it is the current one", () => {
    const shell = readFileSync(join(process.cwd(), "components", "AdminShell.tsx"), "utf8");
    assert.match(shell, /current && current\.children\.length > 0/);
    assert.equal((shell.match(/<header/g) ?? []).length, 1);
    assert.doesNotMatch(shell, /AdminTrail/);
    assert.doesNotMatch(shell, /ADMIN_SIDES/);
    assert.doesNotMatch(shell, /Kosher Travel site/);
    assert.doesNotMatch(shell, /View site/);
  });
});


test("seven menu items, with bookings and clients renamed in the menu", () => {
  assert.deepEqual(ADMIN_SECTIONS.map((section) => section.label), ["Home", "Bookings", "Clients", "Itineraries", "Agents", "Settings", "Archive"]);
  assert.equal(activeSection("/admin/flight-itineraries").label, "Itineraries");
  assert.equal(activeSection("/admin/flight-itineraries", "view=bookings").label, "Bookings");
  assert.equal(activeSection("/admin/duffel").label, "Bookings");
  assert.equal(activeSection("/admin/accounts").label, "Clients");
  assert.equal(activeSection("/admin/messages").label, "Clients");
  assert.equal(activeSection("/admin/team").label, "Agents");
  assert.equal(activeSection("/admin/finances").label, "Settings");
  assert.equal(activeSection("/admin/history").label, "Settings");
  assert.equal(activeSection("/admin/settings/words").label, "Settings");
  assert.equal(activeSection("/admin/travel").label, "Settings");
  assert.equal(activeSection("/admin/kevarim").label, "Archive");
  assert.equal(activeSection("/admin/imports").label, "Archive");
});
