import Link from "next/link";
import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";
import { privacyDir, type PrivacyLang } from "@/lib/privacy-lang";

/** Spanish and Hebrew /delete-account, for signed-out visitors (?lang=es or ?lang=he). Hebrew is right to left. */

import { ES, HE } from "@/lib/delete-account-localized-copy";

const CONTACT = "contact@whitegloveitineraries.com";
const MAILTO = "mailto:" + CONTACT + "?subject=" + encodeURIComponent("Delete my White Glove Itineraries account and data") + "&body=" + encodeURIComponent(
  "Please delete my White Glove Itineraries account and data.\n\nThe email I sign in with:\nThe trip(s), if I only used a trip code:\n",
);

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-10 first:mt-0">
      <h2 className="font-[family-name:var(--font-display)] text-3xl leading-tight text-[var(--navy)]">{title}</h2>
      <div className="mt-4 space-y-4 text-[15px] leading-7 text-stone-600">{children}</div>
    </section>
  );
}

export default function LocalizedDeleteAccount({ lang, signedInPanel }: { lang: Exclude<PrivacyLang, "en">; signedInPanel?: React.ReactNode }) {
  const c = lang === "he" ? HE : ES;
  return (
    <main lang={lang} dir={privacyDir(lang)} className="min-h-screen bg-[var(--cream)]">
      <Navbar />
      <section className="wg-page-hero border-b border-[var(--gold-light)] px-5 py-14 sm:px-8 sm:py-20">
        <div className="mx-auto max-w-3xl">
          <p className="text-xs font-bold uppercase tracking-[0.26em] text-[var(--gold-ink)]">White Glove Itineraries</p>
          <h1 className="mt-5 font-[family-name:var(--font-display)] text-4xl leading-tight text-[var(--navy)] sm:text-5xl">{c.title}</h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-stone-600">{c.intro}</p>
        </div>
      </section>
      <article className="mx-auto max-w-3xl px-5 py-12 sm:px-8">
        <Section title={c.inApp}>
          <ol className="list-decimal space-y-2 ps-6">
            {c.steps.map((s) => <li key={s}>{s}</li>)}
          </ol>
          <p>{c.clearNote}</p>
        </Section>
        <Section title={c.what}>
          <ul className="list-disc space-y-2 ps-6">
            {c.deleted.map((s) => <li key={s}>{s}</li>)}
          </ul>
          <p>{c.kept}</p>
        </Section>
        <Section title={c.deleteTitle}>
          {signedInPanel ?? (
            <>
              <p>
                <Link href={"/login?next=%2Fdelete-account&lang=" + lang} className="font-semibold text-[var(--navy)] underline decoration-[var(--gold)] decoration-2 underline-offset-4">{c.signIn}</Link>
                {c.signInRest}
              </p>
              <p>{c.noAccount}</p>
              <a href={MAILTO} className="inline-flex min-h-11 items-center rounded-full bg-[var(--navy)] px-6 font-semibold text-white">{c.emailButton}</a>
              <p className="text-sm">{c.orWrite} <a href={"mailto:" + CONTACT} className="font-semibold text-[var(--navy)] underline"><bdi>{CONTACT}</bdi></a>.</p>
            </>
          )}
        </Section>
        <p className="mt-10 text-sm text-stone-500">
          {c.seeAlso} <Link href={"/privacy?lang=" + lang + "#account-deletion"} className="underline">{c.privacy}</Link>.
        </p>
      </article>
      <Footer />
    </main>
  );
}
