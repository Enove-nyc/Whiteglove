/**
 * Detecting the White Glove Itineraries Android app's own web view.
 *
 * The native shell appends a token to its WebView user agent, e.g.
 * `WhiteGloveItineraries/1.0.2 (family; beta)` today and something like
 * `WhiteGloveItineraries/1.1.0 (family)` later. Match ONLY the prefix: never the
 * version and never "beta" or "family", so a new shell build keeps working.
 *
 * This is the one place that knows the token. Everything that needs to know
 * "am I inside the app?" (the booking hiding in components/NativeShell.tsx, the
 * inline script below, AppShellFlag, and the Beta badge / Android CTA logic in
 * lib/android-app.ts once it lands) should call isNativeShellUserAgent or read
 * the <html data-wg-native-shell> attribute the script sets.
 *
 * It is a CLIENT-SIDE check on purpose. Prerendered and edge-cached pages are
 * keyed by path and device class, not by user agent, so the server must not vary
 * HTML on it. The same HTML goes to everybody; NATIVE_SHELL_SCRIPT flips one
 * attribute before first paint and CSS plus a hydrated component do the rest.
 */
export const NATIVE_SHELL_UA_TOKEN = "WhiteGloveItineraries/";

export function isNativeShellUserAgent(userAgent: string | null | undefined): boolean {
  return (userAgent ?? "").includes(NATIVE_SHELL_UA_TOKEN);
}

/**
 * Where the app's one link back to the website goes. The BARE domain, never
 * www: the shell keeps www.whitegloveitineraries.com inside the WebView and
 * hands every other host to the system browser, so this opens in Chrome and the
 * www redirect takes over there. (Do not "fix" it to www.)
 */
export const NATIVE_SHELL_SITE_URL = "https://whitegloveitineraries.com/";

/** Copy for that link, exactly. The component renders "Need something else?" muted and "Book on our site" as the link. Placement approved (Account screen, /app gate). */
export const NATIVE_SHELL_SITE_LINK_TEXT = "Need something else? Book on our site";

/**
 * Same bytes on every page for every visitor. Runs before first paint (it sits at
 * the top of <body>) and only ever sets one attribute, so cached HTML never
 * varies. Keep the token in step with NATIVE_SHELL_UA_TOKEN (a test checks).
 */
export const NATIVE_SHELL_SCRIPT =
  'if(navigator.userAgent.indexOf("WhiteGloveItineraries/")>-1)document.documentElement.setAttribute("data-wg-native-shell","1");';

/** Updates-tab copy shown only inside the Android shell. Wording is pending Avraham's OK. */
export const NATIVE_SHELL_TRIP_ALERTS_HEADING = "Trip alerts";
export const NATIVE_SHELL_TRIP_ALERTS_BODY =
  "Phone alerts for flight and schedule changes are coming soon in the next app update. Until then, check this Updates tab for the latest.";
export const NATIVE_SHELL_TRIP_ALERTS_PILL = "Coming soon";
