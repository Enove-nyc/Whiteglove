"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { adminBreadcrumbs, adminHref } from "@/lib/admin-nav";
import { type AdminArea, canOpen } from "@/lib/admin-permissions";

/**
 * A short breadcrumb. The last crumb is the page you are on and is not a link.
 */
export default function AdminTrail({ areas = null }: { areas?: AdminArea[] | null }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const crumbs = adminBreadcrumbs(pathname, search.toString());
  const to = useCallback((href: string) => adminHref(href, pathname), [pathname]);

  const trail = crumbs.map((crumb) => (crumb.href && canOpen(areas, crumb.href.split("#")[0]?.split("?")[0] || crumb.href) ? crumb : { label: crumb.label }));

  return (
    <div className="border-b border-[var(--gold-light)] bg-[#FAF8F3]">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 sm:px-6">
        <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
          <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-stone-500">
            {trail.map((crumb, index) => (
              <li key={`${crumb.label}-${index}`} className="flex items-center gap-2">
                {index > 0 && (
                  <span aria-hidden="true" className="text-[var(--gold-light)]">
                    /
                  </span>
                )}
                {crumb.href ? (
                  <Link href={to(crumb.href)} className="inline-flex min-h-11 items-center hover:text-[var(--navy)] hover:underline">
                    {crumb.label}
                  </Link>
                ) : (
                  <span
                    aria-current={index === trail.length - 1 ? "page" : undefined}
                    className={`inline-flex min-h-11 items-center ${index === trail.length - 1 ? "font-semibold text-[var(--navy)]" : ""}`}
                  >
                    {crumb.label}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </nav>
      </div>
    </div>
  );
}
