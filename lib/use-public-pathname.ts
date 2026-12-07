"use client";

import { usePathname } from "next/navigation";
import { STATIC_VARIANT_PREFIX } from "@/lib/static-variants";

/** The address as the visitor sees it. While a twin is being drawn on the server, usePathname
 *  reports the twin's own address (/static-variant/about); this hands back /about, so a menu
 *  highlights the right page and the server's markup matches what the browser draws. */
export function usePublicPathname(): string {
  const pathname = usePathname() ?? "/";
  if (pathname === STATIC_VARIANT_PREFIX) return "/";
  return pathname.startsWith(`${STATIC_VARIANT_PREFIX}/`) ? pathname.slice(STATIC_VARIANT_PREFIX.length) : pathname;
}
