import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { ADMIN_SECTIONS, adminPathOnly, allAdminDestinations, sectionCatalog } from "@/lib/admin-nav";

const HIDDEN = [
  "/admin/advertisements",
  "/admin/settings/limits",
  "/admin/settings/plans",
  "/admin/settings/growth",
  "/admin/growth",
  "/admin/settings/earnings",
  "/admin/settings/travel-gear",
  "/admin/travel",
  "/admin/settings/words",
  "/admin/settings/about",
  "/admin/settings/move-files",
  "/admin/settings/trello",
  "/admin/settings/travel-essentials",
  "/admin/kevarim",
  "/admin/shuls",
  "/admin/mikvaos",
  "/admin/eruvin",
  "/admin/hechsherim",
  "/admin/imports",
  "/admin/add",
];

describe("the admin menu", () => {
  it("has exactly seven items", () => {
    assert.deepEqual(
      ADMIN_SECTIONS.map((section) => section.label),
      ["Home", "Bookings", "Clients", "Itineraries", "Agents", "Settings", "Archive"],
    );
  });

  it("keeps hidden routes out of the sidebar", () => {
    const nav = new Set(allAdminDestinations().map((item) => adminPathOnly(item.href)));
    for (const href of HIDDEN) {
      assert.equal(nav.has(href), false, `${href} is still in the sidebar`);
    }
    const archive = new Set(sectionCatalog("/admin/kosher-travel").map((item) => item.href));
    assert.ok(archive.has("/admin/kevarim"));
    assert.ok(archive.has("/admin/advertisements"));
    assert.ok(archive.has("/admin/settings/trello"));
    const settings = new Set(sectionCatalog("/admin/settings").map((item) => item.href));
    for (const href of ["/admin/settings/words", "/admin/settings/about", "/admin/travel", "/admin/settings/travel-gear", "/admin/settings/earnings", "/admin/settings/move-files", "/admin/settings/limits", "/admin/settings/plans", "/admin/settings/growth"]) {
      assert.ok(settings.has(href), `${href} is not one click inside Settings`);
      assert.equal(archive.has(href), false, `${href} is still in Archive`);
    }
  });

  it("does not link to /admin/alerts or the travel-essentials redirect", () => {
    const files = [
      "lib/admin-nav.ts",
      "components/AdminShell.tsx",
      "app/admin/page.tsx",
      "app/admin/settings/page.tsx",
      "app/admin/growth/page.tsx",
      "app/admin/kosher-travel/page.tsx",
    ];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      assert.doesNotMatch(source, /\/admin\/alerts/, file);
      assert.doesNotMatch(source, /\/admin\/settings\/travel-essentials/, file);
    }
  });

  it("points Bookings and Itineraries at the flight itinerary records", () => {
    const bookings = ADMIN_SECTIONS.find((section) => section.label === "Bookings");
    const itineraries = ADMIN_SECTIONS.find((section) => section.label === "Itineraries");
    assert.equal(adminPathOnly(bookings?.href ?? ""), "/admin/flight-itineraries");
    assert.equal(itineraries?.href, "/admin/flight-itineraries");
    assert.ok(bookings?.children?.some((child) => child.href === "/admin/duffel"));
    assert.ok(bookings?.children?.some((child) => child.label === "Reminders"));
    assert.ok(ADMIN_SECTIONS.find((section) => section.label === "Clients")?.children?.some((child) => child.href === "/admin/messages"));
    assert.ok(ADMIN_SECTIONS.find((section) => section.label === "Settings")?.children?.some((child) => child.label === "Money" && child.href === "/admin/finances"));
  });

  it("titles Clients and opens Bookings on the record list", () => {
    const clients = readFileSync("app/admin/accounts/page.tsx", "utf8");
    assert.match(clients, /title="Clients"/);
    assert.doesNotMatch(clients, />Home</);
    const bookings = readFileSync("app/admin/flight-itineraries/page.tsx", "utf8");
    assert.match(bookings, /New booking/);
    assert.match(bookings, /view=bookings&new=1/);
    assert.match(bookings, /createdAt/);
    assert.match(bookings, /No bookings recorded yet/);
  });

  it("keeps the account, audit and provider aliases", () => {
    const host = readFileSync("lib/admin-host.ts", "utf8");
    assert.match(host, /\/admin\/users": "\/admin\/accounts"/);
    assert.match(host, /\/admin\/audit-log": "\/admin\/history"/);
    assert.match(host, /\/admin\/providers": "\/admin\/directory\/businesses"/);
  });
});
