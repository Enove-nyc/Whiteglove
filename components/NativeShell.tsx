"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import {
  isNativeShellUserAgent,
  NATIVE_SHELL_SITE_URL,
  NATIVE_SHELL_TRIP_ALERTS_BODY,
  NATIVE_SHELL_TRIP_ALERTS_HEADING,
  NATIVE_SHELL_TRIP_ALERTS_PILL,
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

/**
 * Replaces the web-push opt-in on the Updates tab inside the Android app.
 * Web push cannot work in an Android WebView, so this is a quiet "coming soon"
 * card, not a control. The wording is pending Avraham's OK.
 *
 * Cache-safe like the rest of this file: the server snapshot is not the shell,
 * so prerendered HTML never includes the card. After hydration the shell
 * renders it and a normal browser keeps returning null.
 */
export function NativeShellTripAlertsCardView({ shell }: { shell: boolean }) {
  if (!shell) return null;
  return (
    <section
      className="wg-shell-trip-alerts rounded-2xl border border-slate-200 bg-white p-4"
      aria-labelledby="wg-shell-trip-alerts-heading"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 id="wg-shell-trip-alerts-heading" className="text-sm font-semibold text-[#15204A]">
          {NATIVE_SHELL_TRIP_ALERTS_HEADING}
        </h2>
        {/* A label, not a button or toggle: it must not do anything. */}
        <span
          className="shrink-0 rounded-full border border-[#C6A15B]/60 bg-[#F7F4EE] px-2.5 py-0.5 text-[11px] font-semibold text-[#6B4A1C]"
          aria-disabled="true"
          aria-label="Phone alerts coming soon"
        >
          {NATIVE_SHELL_TRIP_ALERTS_PILL}
        </span>
      </div>
      <p className="mt-1.5 text-xs leading-5 text-slate-600">{NATIVE_SHELL_TRIP_ALERTS_BODY}</p>
    </section>
  );
}

export function NativeShellTripAlertsCard() {
  return <NativeShellTripAlertsCardView shell={useIsNativeShell()} />;
}
