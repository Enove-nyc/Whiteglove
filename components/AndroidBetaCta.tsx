import Link from "next/link";
import GooglePlayBadge from "@/components/GooglePlayBadge";
import { ANDROID_PLAY_STORE_URL, ANDROID_PLAY_TESTING_URL } from "@/lib/android-app";

/**
 * Android-only opt-in path and the after-opt-in Play Store listing. Visibility is
 * toggled by data-wg-android on <html> (see AndroidPlatformScript), so the
 * prerendered HTML can stay identical for every visitor.
 */
export default function AndroidBetaCta({
  compact = false,
  inApp = false,
}: {
  compact?: boolean;
  inApp?: boolean;
}) {
  return (
    <>
      <div className="wg-android-only">
        <GooglePlayBadge href={ANDROID_PLAY_TESTING_URL} />
        <p className={compact ? "mt-2 max-w-md text-sm leading-relaxed text-slate-600" : "mt-3 max-w-xl text-sm leading-relaxed text-slate-600"}>
          After you join the test, install or update from the{" "}
          <a href={ANDROID_PLAY_STORE_URL} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
            Play Store listing
          </a>
          . That page works only after you opt in, and only once the beta is released. Don&apos;t sideload an APK.
        </p>
      </div>
      <div className="wg-non-android">
        <p className={compact ? "max-w-md text-sm leading-relaxed text-slate-600" : "max-w-xl text-base leading-relaxed text-slate-700"}>
          {inApp
            ? "The Google Play beta is for Android phones. On this device, keep using the traveler app in your browser, or add it to your home screen (on iPhone or iPad, open it in Safari, tap Share, then Add to Home Screen). There is no iPhone App Store app."
            : "The Google Play beta is for Android phones. On this device, open the traveler app in your browser, or add it to your home screen (on iPhone or iPad, open it in Safari, tap Share, then Add to Home Screen). There is no iPhone App Store app."}
        </p>
        {!inApp && (
          <Link href="/app?enter=1" className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-[#15204A] px-5 font-semibold text-white">
            Open the app in your browser
          </Link>
        )}
      </div>
    </>
  );
}
