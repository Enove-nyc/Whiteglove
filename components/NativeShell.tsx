"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import {
  isNativeShellUserAgent,
  NATIVE_SHELL_SITE_URL,
} from "@/lib/native-shell";

/**
 * Booking and search belong to the website; inside the Android app the trip is
 * itinerary-only, with one small link back to the site.
 *
 * Nothing here changes what the SERVER sends. The HTML is identical for every
 * visitor (it is prerendered / edge-cached by path and device class, not by user
 * agent). Two things act on the client:
 *
 *  1. CSS (app/globals.css) hides `.wg-shell-hide` the moment
 *     <html data-wg-native-shell> is set by the inline script, before first paint,
 *     so there is no flash of a booking link in the app.
 *  2. After hydration these components read the user agent and stop rendering the
 *     hidden pieces entirely, so no booking link stays in the DOM in the app.
 *
 * useSyncExternalStore's server snapshot is `false`, so hydration matches the
 * server HTML and a normal browser is untouched.
 */
const noopSubscribe = () => () => {};

export function useIsNativeShell(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => isNativeShellUserAgent(navigator.userAgent),
    () => false,
  );
}

/** Pure views, so tests can render both modes without a browser. */
export function HideInNativeShellView({ shell, children }: { shell: boolean; children: ReactNode }) {
  if (shell) return null;
  // display: contents keeps the wrapper out of layout; the CSS rule wins with !important.
  return <span className="wg-shell-hide contents">{children}</span>;
}

export function NativeShellSiteLinkView({ shell }: { shell: boolean }) {
  if (!shell) return null;
  // Plain same-window anchor to the BARE domain: the shell opens other hosts in
  // the system browser. No target="_blank" (it opens nothing in this web view).
  // Placement is pending approval; this renders wherever it is dropped in.
  return (
    <p className="wg-shell-site-link py-2 text-center text-xs text-slate-600">
      Need something else?{" "}
      <a
        href={NATIVE_SHELL_SITE_URL}
        className="-my-3 inline-block py-3 font-semibold text-[#15204A] underline decoration-[#C6A15B] underline-offset-4"
      >
        Book on our site
      </a>
    </p>
  );
}

/** Wrap any booking, search or marketing entry point that is reachable from an app route. */
export function HideInNativeShell({ children }: { children: ReactNode }) {
  return <HideInNativeShellView shell={useIsNativeShell()}>{children}</HideInNativeShellView>;
}

/** The single link back to the website. Renders only inside the app. */
export default function NativeShellSiteLink() {
  return <NativeShellSiteLinkView shell={useIsNativeShell()} />;
}
