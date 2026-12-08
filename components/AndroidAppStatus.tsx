import { ANDROID_APP_LIVE, ANDROID_PLAY_STORE_URL } from "@/lib/android-app";

/**
 * What the site says about the Android app: "Android app coming soon" (plain
 * text, no button) until ANDROID_APP_LIVE in lib/android-app.ts is flipped to
 * true, then a normal "Download the app" button to Google Play.
 *
 * `live` is a prop only so a test can render both states; pages leave it off.
 */
export default function AndroidAppStatus({ live = ANDROID_APP_LIVE, className = "" }: { live?: boolean; className?: string }) {
  if (live) {
    return (
      <a
        href={ANDROID_PLAY_STORE_URL}
        className={`inline-flex min-h-12 items-center rounded-xl bg-[#15204A] px-5 font-semibold text-white ${className}`}
      >
        Download the app
      </a>
    );
  }
  return <p className={`text-sm font-semibold text-slate-600 ${className}`}>Android app coming soon</p>;
}
