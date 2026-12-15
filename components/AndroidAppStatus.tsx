import { ANDROID_APP_LIVE, ANDROID_PLAY_STORE_URL } from "@/lib/android-app";

/**
 * The Android app button: a regular "Get it on Google Play" button to the store listing,
 * shown while ANDROID_APP_LIVE in lib/android-app.ts is true. Nothing is rendered otherwise,
 * so the site never says the app is coming soon.
 */
export default function AndroidAppStatus({ live = ANDROID_APP_LIVE, className = "" }: { live?: boolean; className?: string }) {
  if (live) {
    return (
      <a
        href={ANDROID_PLAY_STORE_URL}
        aria-label="Get it on Google Play"
        className={`inline-flex min-h-12 flex-col justify-center rounded-xl bg-[#15204A] px-5 py-2 text-white ${className}`}
      >
        <span className="text-base font-semibold leading-tight">Get it on Google Play</span>
      </a>
    );
  }
  return null;
}
