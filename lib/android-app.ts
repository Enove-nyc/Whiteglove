/**
 * Detecting a request that comes from the Android app.
 *
 * The app is a Trusted Web Activity wrapping this site. Its WebView tags every
 * request with the app's package name in `X-Requested-With`, and the launch
 * navigation additionally carries an `android-app://<package>` referrer. Either
 * one identifies the app; an ordinary browser sends neither.
 *
 * Keep public/.well-known/assetlinks.json in step with the packages and
 * fingerprints below. The canonical traveler package is
 * com.whitegloveitineraries.family.
 */
/**
 * TWAs that wrap this domain: the traveler app (canonical .family package, plus
 * the earlier .app package) and the Advisor app. They are separate Play
 * listings with separate package names, and they launch on the bare domain and
 * want the planner app — so each must be recognized here. (Recognizing only the
 * traveler package is why the Advisor app opened on the marketing home page.)
 */
export const ANDROID_FAMILY_PACKAGE = "com.whitegloveitineraries.family";
export const ANDROID_LEGACY_ITINERARIES_PACKAGE = "com.whitegloveitineraries.app";
export const ANDROID_ADVISOR_PACKAGE = "com.whitegloveadvisor.app";

export const ANDROID_APP_PACKAGES = [
  ANDROID_FAMILY_PACKAGE,
  ANDROID_LEGACY_ITINERARIES_PACKAGE,
  ANDROID_ADVISOR_PACKAGE,
] as const;

/** The canonical traveler package. */
export const ANDROID_APP_PACKAGE = ANDROID_FAMILY_PACKAGE;

/** Play App Signing (deployment) certificate for the .family listing. From Play Console > App integrity, 7 December 2026. */
export const ANDROID_FAMILY_PLAY_SIGNING_SHA256 =
  "1B:42:78:E9:FD:A6:AB:48:CA:D7:31:E8:D2:5B:BF:7B:D2:57:A8:56:55:EC:4C:52:3F:C9:F7:F1:B7:01:72:40";

/** Upload certificate for the .family listing. Same Console page. */
export const ANDROID_FAMILY_UPLOAD_SHA256 =
  "3A:F9:8D:E9:A3:DA:39:F9:FF:3A:34:F1:DE:BF:00:B3:30:AD:2E:DC:19:E6:50:03:FF:70:12:C8:ED:8F:68:0A";

/** Public open-testing join link for the traveler app. */
export const ANDROID_PLAY_TESTING_URL =
  "https://play.google.com/apps/testing/com.whitegloveitineraries.family";

/** Production store listing, used only when that listing is open to everyone. */
export const ANDROID_PLAY_STORE_URL =
  "https://play.google.com/store/apps/details?id=com.whitegloveitineraries.family";

/** True when the public Play Store listing should be advertised as generally available. */
export function itinerariesPlayStoreIsLive(): boolean {
  return process.env.NEXT_PUBLIC_ITINERARIES_PLAY_STORE_AVAILABLE === "1";
}

/**
 * Where to send a traveler who wants the Android app: the public store listing
 * once it is available, otherwise the open-testing join link.
 */
export function itinerariesPlayUrl(): string {
  return itinerariesPlayStoreIsLive() ? ANDROID_PLAY_STORE_URL : ANDROID_PLAY_TESTING_URL;
}

/** True for Android phones and tablets. Used only on the client so cached HTML can stay identical. */
export function isAndroidUserAgent(userAgent: string | null | undefined): boolean {
  return /Android/i.test(userAgent ?? "");
}

/**
 * The native traveler shell identifies itself with the token WhiteGloveItineraries/
 * plus "beta" and/or "family". In that case the shell draws its own Beta mark,
 * so the website must not add another.
 */
export function isNativeFamilyBetaShell(userAgent: string | null | undefined): boolean {
  const ua = userAgent ?? "";
  return ua.includes("WhiteGloveItineraries/") && /beta|family/i.test(ua);
}

/**
 * Runs in every page's HTML (same bytes for every visitor) and sets
 * data-wg-android / data-wg-native-beta-shell on <html> so CSS can show the
 * Android opt-in path or hide a web Beta badge without a per-user prerender.
 * Keep the checks in step with isAndroidUserAgent and isNativeFamilyBetaShell.
 */
export const ANDROID_PLATFORM_SCRIPT =
  'document.documentElement.dataset.wgAndroid=/Android/i.test(navigator.userAgent)?"1":"0";' +
  'document.documentElement.dataset.wgNativeBetaShell=navigator.userAgent.includes("WhiteGloveItineraries/")&&/beta|family/i.test(navigator.userAgent)?"1":"0";';

/**
 * True when these request headers belong to one of the Android apps' WebViews.
 *
 * Takes a plain accessor rather than a Headers object so it is trivial to test
 * and works against any header source (Fetch Headers, NextRequest.headers).
 *
 * Best-effort on the server: current Chrome no longer sends X-Requested-With,
 * and the android-app:// referrer only rides the launch navigation. The reliable
 * catch is the client-side standalone check on the home page
 * (components/StandaloneAppRedirect.tsx), which needs no header at all.
 */
export function isAndroidAppHeaders(get: (name: string) => string | null): boolean {
  const requestedWith = get("x-requested-with")?.trim();
  if (requestedWith && (ANDROID_APP_PACKAGES as readonly string[]).includes(requestedWith)) {
    return true;
  }
  const referer = get("referer")?.trim() ?? "";
  return ANDROID_APP_PACKAGES.some((pkg) => referer.startsWith(`android-app://${pkg}`));
}
