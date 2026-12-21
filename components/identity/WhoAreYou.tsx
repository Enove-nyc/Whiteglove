"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import PersonalCodeClaim from "@/components/identity/PersonalCodeClaim";
import { withKeptLang } from "@/lib/keep-trip-lang";
import { WHO_COPY, whoError, type WhoLang } from "@/lib/who-copy";

type Who = { title: string; travelers: { memberId: string; firstName: string }[] };

/** "Who are you?" — first names only; picking one asks for that person's code. */
export default function WhoAreYou({ shareId, lang = "en", dir: _dir }: { shareId: string; lang?: WhoLang; dir?: "rtl" | "ltr" }) {
  const t = WHO_COPY[lang];
  const [who, setWho] = useState<Who | null>(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<Who["travelers"][number] | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/trip-identity/who?share=${encodeURIComponent(shareId)}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => { const data = await response.json() as Who & { message?: string }; if (!response.ok) throw new Error(data.message || "This trip link is not active."); setWho(data); })
      .catch((problem) => { if (!controller.signal.aborted) setError(problem instanceof Error ? problem.message : WHO_COPY[lang].notActive); });
    return () => controller.abort();
  }, [shareId, lang]);
  // Signing in with email instead keeps the language the trip link asked for.
  const next = withKeptLang(`/i/${encodeURIComponent(shareId)}/app`, lang === "en" ? null : lang);
  return <section lang={lang} dir={lang === "he" ? "rtl" : "ltr"} className="rounded-xl border border-[var(--gold-light)] bg-white p-6 text-[#15204A]">
    <h1 className="text-2xl font-bold">{who?.title ?? t.yourTrip}</h1>
    <h2 className="mt-4 text-lg font-semibold">{t.whoAreYou}</h2>
    {error ? <p role="alert" className="mt-2 text-sm text-red-800">{whoError(error, lang)}</p> : null}
    {!who && !error ? <p className="mt-2 text-sm text-slate-600">{t.loading}</p> : null}
    {who && !picked ? <ul className="mt-3 grid gap-2">{who.travelers.map((t) => <li key={t.memberId}>
      <button type="button" onClick={() => setPicked(t)} className="flex min-h-12 w-full items-center rounded-xl border border-slate-300 px-4 text-start font-semibold hover:border-[#15204A]">{t.firstName}</button>
    </li>)}</ul> : null}
    {picked ? <>
      <PersonalCodeClaim shareId={shareId} memberId={picked.memberId} firstName={picked.firstName} lang={lang} dir={lang === "he" ? "rtl" : "ltr"} />
      <button type="button" onClick={() => setPicked(null)} className="mt-3 min-h-11 text-sm font-semibold underline">{t.notName(picked.firstName)}</button>
    </> : null}
    <div className="mt-6 space-y-2 text-sm text-slate-600">
      <p>{t.haveAccount} <Link href={`/login?next=${encodeURIComponent(next)}`} className="font-semibold text-[var(--accent-text)] underline underline-offset-4">{t.signInEmail}</Link>{t.instead}</p>
      <p><Link href={withKeptLang("/app?enter=1", lang === "en" ? null : lang)} className="inline-flex min-h-11 items-center font-semibold text-[var(--accent-text)] underline underline-offset-4">{t.openAnotherLink}</Link></p>
    </div>
  </section>;
}
