"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import AdminSearch from "@/components/AdminSearch";
import { ADMIN_SECTIONS, activeSection, adminHref, adminPathOnly, toAdminPath, visibleAdminBreadcrumbs } from "@/lib/admin-nav";
import { type AdminArea, canOpen } from "@/lib/admin-permissions";

/**
 * One header. The seven items are the menu. A section's own links show in
 * that same header only while you are inside it.
 */
export default function AdminShell({ areas = null, children }: { areas?: AdminArea[] | null; children: React.ReactNode }) {
  const pathname = usePathname();
  const [navOpen, setNavOpen] = useState(false);
  const here = adminPathOnly(toAdminPath(pathname));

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
        <div className="mx-auto flex max-w-7xl items-center gap-x-3 px-4 py-2 sm:px-6">
          <button
            type="button"
            onClick={() => setNavOpen((open) => !open)}
            aria-expanded={navOpen}
            aria-controls="admin-nav"
            className="min-h-11 rounded-md border border-[var(--gold-light)] px-3 text-sm text-[var(--navy)] lg:hidden"
          >
            {navOpen ? "Close" : "Menu"}
          </button>
          <Link href={adminHref("/admin", pathname)} className="inline-flex min-h-11 items-center text-xs font-bold uppercase tracking-[0.18em] text-[var(--navy)]">
            White Glove
          </Link>
          <Suspense fallback={null}>
            <AdminMenuSearch
              areas={areas}
              pathname={pathname}
              open={navOpen}
              onNavigate={() => setNavOpen(false)}
            />
          </Suspense>
          <AdminSearch areas={areas} pathname={pathname} />
        </div>
        <Suspense fallback={null}>
          <AdminChildLinks areas={areas} pathname={pathname} open={navOpen} onNavigate={() => setNavOpen(false)} />
        </Suspense>
        <Suspense fallback={null}>
          <AdminCrumb pathname={pathname} areas={areas} />
        </Suspense>
      </header>

      <main id="admin-main" className={`mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 ${navOpen ? "hidden lg:block" : "block"}`}>
        {children}
      </main>

      <footer
        className="mt-auto border-t border-[var(--gold-light)] bg-[#FAF8F3]"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="mx-auto flex w-full max-w-7xl items-center px-4 py-4 text-xs sm:px-6">
          <span className="font-semibold uppercase tracking-[0.12em] text-[var(--gold-ink)]">White Glove admin</span>
        </div>
      </footer>
    </div>
  );
}

function AdminCrumb({ pathname, areas }: { pathname: string; areas: AdminArea[] | null }) {
  const search = useSearchParams();
  const crumbs = visibleAdminBreadcrumbs(pathname, search.toString());
  if (!crumbs) return null;
  const to = (href: string) => adminHref(href, pathname);
  return (
    <nav aria-label="Breadcrumb" className="w-full px-0 pb-1 text-xs text-stone-500">
      <ol className="flex flex-wrap items-center gap-x-1.5">
        {crumbs.map((crumb, index) => {
          const href = crumb.href && canOpen(areas, adminPathOnly(crumb.href)) ? crumb.href : undefined;
          return (
            <li key={`${crumb.label}-${index}`} className="flex items-center gap-1.5">
              {index > 0 && <span aria-hidden="true">/</span>}
              {href ? (
                <Link href={to(href)} className="hover:text-[var(--navy)] hover:underline">
                  {crumb.label}
                </Link>
              ) : (
                <span aria-current={index === crumbs.length - 1 ? "page" : undefined} className={index === crumbs.length - 1 ? "font-semibold text-[var(--navy)]" : undefined}>
                  {crumb.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function AdminMenuSearch({
  areas,
  pathname,
  open,
  onNavigate,
}: {
  areas: AdminArea[] | null;
  pathname: string;
  open: boolean;
  onNavigate: () => void;
}) {
  const search = useSearchParams();
  return <AdminMenu areas={areas} pathname={pathname} search={search.toString()} open={open} onNavigate={onNavigate} />;
}

function AdminMenu({
  areas,
  pathname,
  search,
  open,
  onNavigate,
}: {
  areas: AdminArea[] | null;
  pathname: string;
  search: string;
  open: boolean;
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
    <nav id="admin-nav" aria-label="Admin" className={`${open ? "flex" : "hidden"} w-full flex-col gap-1 lg:flex lg:w-auto lg:flex-row lg:items-center`}>
      {sections.map((item) => {
        const active = item.label === section.label;
        return (
          <Link
            key={item.label}
            href={to(item.target)}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={`inline-flex min-h-11 items-center rounded-md px-3 text-sm font-semibold transition ${
              active ? "bg-[var(--navy)] text-white" : "text-[var(--navy)] hover:bg-[var(--cream-deep)]"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function AdminChildLinks({
  areas,
  pathname,
  open,
  onNavigate,
}: {
  areas: AdminArea[] | null;
  pathname: string;
  open: boolean;
  onNavigate: () => void;
}) {
  const search = useSearchParams().toString();
  const here = adminPathOnly(toAdminPath(pathname));
  const section = activeSection(here, search);
  const to = (href: string) => adminHref(href, pathname);
  const current = ADMIN_SECTIONS.find((item) => item.label === section.label);
  const children = (current?.children ?? []).filter((child) => canOpen(areas, adminPathOnly(child.href)));
  if (!current?.children?.length || children.length === 0) return null;
  return (
    <ul className={`${open ? "flex" : "hidden"} mx-auto max-w-7xl flex-wrap gap-x-1 px-4 pb-1 sm:px-6 lg:flex`}>
      {children.map((child) => {
        const currentChild = isCurrentChild(child.href, here, search);
        return (
          <li key={child.href}>
            <Link
              href={to(child.href)}
              onClick={onNavigate}
              aria-current={currentChild ? "page" : undefined}
              className={`inline-flex min-h-11 items-center rounded px-2 text-sm ${
                currentChild ? "font-semibold text-[var(--navy)] underline decoration-[var(--gold)] underline-offset-4" : "text-stone-600 hover:text-[var(--navy)]"
              }`}
            >
              {child.label}
            </Link>
          </li>
        );
      })}
    </ul>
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
