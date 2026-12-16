"use client";

import { useRouter } from "next/navigation";

export default function AppUtilityHeader({ title, lang = "en", dir: _dir, back = "Back" }: { title: string; lang?: "en" | "es" | "he"; dir?: "rtl" | "ltr"; back?: string }) {
  const rtl = lang === "he";
  const router = useRouter();
  return <header lang={lang} dir={rtl ? "rtl" : "ltr"} className="sticky top-0 z-20 border-b border-slate-200 bg-white pt-[env(safe-area-inset-top)] text-[#15204A]">
    <div className="mx-auto flex min-h-16 max-w-3xl items-center px-3">
      <button type="button" onClick={() => { if (window.history.length > 1) router.back(); else router.replace("/app?enter=1"); }} lang={lang} dir={rtl ? "rtl" : "ltr"} className="min-h-12 rounded-lg px-3 text-sm font-semibold">{/* ‹ is mirrored by the browser in right-to-left text, so in Hebrew it already points right. */}
        <span aria-hidden="true" className={rtl ? "inline-block" : undefined}>‹</span> {back}</button>
      <span className="flex-1 text-center font-bold">{title}</span><span className="w-16" />
    </div>
  </header>;
}
