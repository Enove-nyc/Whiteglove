import Link from "next/link";
import AppUtilityHeader from "@/components/companion/AppUtilityHeader";
import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";
import { privacyDir, type PrivacyLang } from "@/lib/privacy-lang";

/**
 * Spanish and Hebrew /privacy. The English page stays in PrivacyView and
 * AppPrivacyNotice; this is the same policy in Spanish and Hebrew, including
 * the travel app section (Wallet files, voice calls, AI features, maps and
 * place search, push notifications). Hebrew is right to left.
 */

import { ES, HE, type Block } from "@/lib/privacy-localized-copy";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-10 first:mt-0">
      <h2 className="font-[family-name:var(--font-display)] text-3xl leading-tight text-[var(--navy)]">{title}</h2>
      <div className="mt-4 space-y-4 text-[15px] leading-7 text-stone-600">{children}</div>
    </section>
  );
}

function Blocks({ blocks, contactEmail }: { blocks: Block[]; contactEmail: string }) {
  return <>{blocks.map((b) => (
    <Section key={b.title} title={b.title}>
      {b.paras?.map((p, i) => <p key={i}>{p}{b.title && i === (b.paras?.length ?? 0) - 1 && b.contact === true ? <> <a href={"mailto:" + contactEmail} className="font-semibold text-[var(--navy)] underline decoration-[var(--gold)] decoration-2 underline-offset-4">{contactEmail}</a>.</> : null}</p>)}
      {b.items && <ul className="glove-list space-y-2">{b.items.map((it, i) => <li key={i}>{it.label ? <><strong className="text-[var(--navy)]">{it.label}</strong> — {it.text}</> : it.text}</li>)}</ul>}
      {b.subs?.map((sub) => (
        <div key={sub.title}>
          <h3 className="mt-6 text-lg font-semibold text-[var(--navy)]">{sub.title}</h3>
          {sub.paras.map((p, i) => <p key={i} className="mt-3">{p}</p>)}
        </div>
      ))}
    </Section>
  ))}</>;
}

export default function LocalizedPrivacy({ lang, contactEmail, inApp = false }: { lang: Exclude<PrivacyLang, "en">; contactEmail: string; inApp?: boolean }) {
  const c = lang === "he" ? HE : ES;
  const dir = privacyDir(lang);
  const withLang = (path: string) => path + "?lang=" + lang;
  return (
    <main lang={lang} dir={dir} className="min-h-screen bg-[var(--cream)]">
      {inApp ? <AppUtilityHeader title={c.title} /> : <Navbar />}
      <section className="wg-page-hero border-b border-[var(--gold-light)] px-5 py-14 sm:px-8 sm:py-20">
        <div className="mx-auto max-w-3xl">
          <p className="text-xs font-bold uppercase tracking-[0.26em] text-[var(--gold-ink)]">{c.kicker}</p>
          <h1 className="mt-5 font-[family-name:var(--font-display)] text-4xl leading-tight text-[var(--navy)] sm:text-5xl">{c.title}</h1>
          <p className="mt-4 text-sm text-stone-500">{c.updated}</p>
        </div>
      </section>
      <article className="wg-prose mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
        <p className="text-[15px] leading-7 text-stone-600">{c.intro}</p>
        <Blocks blocks={c.blocks} contactEmail={contactEmail} />
      </article>
      <section id="account-deletion" className="mx-auto max-w-3xl scroll-mt-24 px-5 pb-12 pt-4 sm:px-8">
        <h2 className="font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">{c.deleteTitle}</h2>
        <p className="mt-3 text-sm leading-7 text-stone-700">
          {c.deleteText} <Link href={withLang("/delete-account")} className="font-semibold underline underline-offset-4">{c.deleteLink}</Link>.
        </p>
        <a className="mt-3 inline-flex min-h-11 items-center font-semibold underline underline-offset-4" href={"mailto:" + contactEmail + "?subject=White%20Glove%20Itineraries%20account%20deletion"}>{c.deleteMail}</a>
      </section>
      <section aria-labelledby="app-privacy" className="wg-prose mx-auto max-w-3xl px-5 py-10 sm:px-8">
        <h2 id="app-privacy" className="font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">{c.appTitle}</h2>
        <p className="mt-3 text-sm text-stone-500">{c.appUpdated}</p>
        <div className="mt-2">
          {c.appBlocks.map((b) => (
            <div key={b.title}>
              <h3 className="mt-6 text-xl font-semibold">{b.title}</h3>
              {b.paras?.map((p, i) => <p key={i} className="mt-3">{p}</p>)}
              {b.subs?.map((sub) => (
                <div key={sub.title}>
                  <h4 className="mt-6 text-lg font-semibold text-[var(--navy)]">{sub.title}</h4>
                  {sub.paras.map((p, i) => <p key={i} className="mt-3">{p}</p>)}
                </div>
              ))}
            </div>
          ))}
        </div>
      </section>
      {!inApp && <Footer />}
    </main>
  );
}
