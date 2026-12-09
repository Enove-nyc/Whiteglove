import Link from "next/link";
import { ANDROID_APP_LIVE, ANDROID_PLAY_STORE_URL } from "@/lib/android-app";

/** Keep existing Android access until the owner approves switching to the Play listing. */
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
  return <Link href="/android-beta" className={'inline-flex min-h-12 items-center rounded-xl border border-slate-300 bg-white px-5 font-semibold ' + className}>Android beta</Link>;
}
