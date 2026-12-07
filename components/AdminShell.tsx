"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import AdminSearch from "@/components/AdminSearch";
import AdminTrail from "@/components/AdminTrail";
import { ADMIN_SECTIONS, activeSection, adminHref, adminPathOnly, toAdminPath } from "@/lib/admin-nav";
import { type AdminArea, canOpen } from "@/lib/admin-permissions";

/**
 * The frame every admin screen sits in.
 *
 * Seven items down the left. A section shows its own few links only while
 * you are inside it. Area gates still decide what a person may open; this
 * only hides a door that would refuse them.
 */
export default function AdminShell({ areas = null, children }: { areas?: AdminArea[] | null; children: React.ReactNode }) {
  const pathname = usePathname();
  const [navOpen, setNavOpen] = useState(false);
  const here = adminPathOnly(toAdminPath(pathname));
  const to = (href: string) => adminHref(href, pathname);

  if (here === "/admin/login") return <>{children}</>;

  return (
    <div className="wg-admin flex min-h-screen flex-col bg-[var(--cream)]">
      <a
        href="#admin-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:border focus:border-[var(--navy)] focus:bg-white focus:px-3 focus:py-2 focus:text-sm"
      >
        Skip to the page
      </a>

      <header
        className="sticky top-0 z-30 border-b border-[var(--gold-light)] bg-[#FAF8F3]"
        style={{ paddingTop: "env(safe-area-inset-top)" }}
      >
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => setNavOpen((open) => !open)}
            aria-expanded={navOpen}
            aria-controls="admin-nav"
            className="min-h-11 rounded-md border border-[var(--gold-light)] px-3 text-sm text-[var(--navy)] lg:hidden"
          >
            {navOpen ? "Close" : "Menu"}
          </button>

          <Link href={to("/admin")} className="inline-flex min-h-11 items-center text-xs font-bold uppercase tracking-[0.18em] text-[var(--navy)]">
            White Glove
          </Link>
          <span aria-hidden="true" className="hidden text-[var(--gold-light)] sm:inline">
            /
          </span>
          <Suspense fallback={<span className="hidden text-xs font-bold uppercase tracking-[0.14em] text-[var(--gold-ink)] sm:inline">Home</span>}>
            <SectionCrumb pathname={pathname} />
          </Suspense>
          <AdminSearch areas={areas} pathname={pathname} />
        </div>
      </header>

      <Suspense fallback={null}>
        <AdminTrail areas={areas} />
      </Suspense>

      <div className="mx-auto flex w-full max-w-6xl flex-1 gap-8 px-4 py-6 sm:px-6">
        <aside
          id="admin-nav"
          className={`${navOpen ? "block" : "hidden"} w-full shrink-0 lg:sticky lg:top-20 lg:block lg:max-h-[calc(100vh-6rem)] lg:w-52 lg:overflow-y-auto`}
        >
          <Suspense fallback={<AdminMenu areas={areas} pathname={pathname} search="" onNavigate={() => setNavOpen(false)} />}>
            <AdminMenuSearch areas={areas} pathname={pathname} onNavigate={() => setNavOpen(false)} />
          </Suspense>
        </aside>

        <main id="admin-main" className={`min-w-0 flex-1 ${navOpen ? "hidden lg:block" : "block"}`}>
          {children}
        </main>
      </div>

      <footer
        className="mt-auto border-t border-[var(--gold-light)] bg-[#FAF8F3]"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="mx-auto flex w-full max-w-6xl items-center px-4 py-4 text-xs sm:px-6">
          <span className="font-semibold uppercase tracking-[0.12em] text-[var(--gold-ink)]">White Glove admin</span>
        </div>
      </footer>
    </div>
  );
}

function SectionCrumb({ pathname }: { pathname: string }) {
  const search = useSearchParams();
  const here = adminPathOnly(toAdminPath(pathname));
  const section = activeSection(here, search.toString());
  return <span className="hidden text-xs font-bold uppercase tracking-[0.14em] text-[var(--gold-ink)] sm:inline">{section.label}</span>;
}

function AdminMenuSearch({
  areas,
  pathname,
  onNavigate,
}: {
  areas: AdminArea[] | null;
  pathname: string;
  onNavigate: () => void;
}) {
  const search = useSearchParams();
  return <AdminMenu areas={areas} pathname={pathname} search={search.toString()} onNavigate={onNavigate} />;
}

function AdminMenu({
  areas,
  pathname,
  search,
  onNavigate,
}: {
  areas: AdminArea[] | null;
  pathname: string;
  search: string;
  onNavigate: () => void;
}) {
  const here = adminPathOnly(toAdminPath(pathname));
  const section = activeSection(here, search);
  const to = (href: string) => adminHref(href, pathname);
  const sections = ADMIN_SECTIONS.map((item) => {
    const children = (item.children ?? []).filter((child) => canOpen(areas, adminPathOnly(child.href)));
    const own = canOpen(areas, adminPathOnly(item.href));
    if (!own && children.length === 0) return null;
    return { ...item, target: own ? item.href : children[0].href, children };
  }).filter((item) => item !== null);

  return (
    <nav aria-label="Admin" className="space-y-1">
      {sections.map((item) => {
        const current = item.label === section.label;
        return (
          <div key={item.label}>
            <Link
              href={to(item.target)}
              onClick={onNavigate}
              aria-current={current ? "page" : undefined}
              className={`block rounded-md px-3 py-2.5 text-sm font-semibold transition ${
                current ? "bg-[var(--navy)] text-white" : "text-[var(--navy)] hover:bg-[var(--cream-deep)]"
              }`}
            >
              {item.label}
            </Link>
            {current && item.children.length > 0 && (
              <ul className="mb-2 ml-3 mt-1 space-y-0.5 border-l border-[var(--gold-light)] pl-3">
                {item.children.map((child) => {
                  const currentChild = isCurrentChild(child.href, here, search);
                  return (
                    <li key={child.href}>
                      <Link
                        href={to(child.href)}
                        onClick={onNavigate}
                        aria-current={currentChild ? "page" : undefined}
                        className={`block rounded px-2 py-1.5 text-sm transition ${
                          currentChild
                            ? "font-semibold text-[var(--navy)] underline decoration-[var(--gold)] underline-offset-4"
                            : "text-stone-600 hover:text-[var(--navy)]"
                        }`}
                      >
                        {child.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}

function isCurrentChild(href: string, here: string, search: string): boolean {
  const [pathAndQuery, hash] = href.split("#");
  const [base, query = ""] = (pathAndQuery ?? "").split("?");
  if (hash || here !== base) return false;
  const wanted = new URLSearchParams(query);
  const have = new URLSearchParams(search);
  for (const [key, value] of wanted) {
    if (have.get(key) !== value) return false;
  }
  return wanted.size > 0 || !have.has("view");
}
