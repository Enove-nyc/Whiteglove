import { ANDROID_APP_LIVE, ANDROID_PLAY_STORE_URL } from "@/lib/android-app";

/**
 * What the site says about the Android app: "Android app coming soon" (plain
 * text, no button) until ANDROID_APP_LIVE in lib/android-app.ts is flipped to
 * true, then a regular, official-style "Download the app / Get it on Google Play" button to the store listing.
 *
 * `live` is a prop only so a test can render both states; pages leave it off.
 */
export default function AndroidAppStatus({ live = ANDROID_APP_LIVE, className = "" }: { live?: boolean; className?: string }) {
  if (live) {
    return (
      <a
        href={ANDROID_PLAY_STORE_URL}
        aria-label="Download the app: get it on Google Play"
        className={`inline-flex min-h-12 flex-col justify-center rounded-xl bg-[#15204A] px-5 py-2 text-white ${className}`}
      >
        <span className="text-[11px] font-medium uppercase tracking-wider text-white/80">Get it on Google Play</span>
        <span className="text-base font-semibold leading-tight">Download the app</span>
      </a>
    );
  }
  return <p className={`text-sm font-semibold text-slate-600 ${className}`}>Android app coming soon</p>;
}
