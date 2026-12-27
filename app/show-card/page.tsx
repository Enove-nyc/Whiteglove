import Link from "next/link";
import { pageLang } from "@/lib/page-lang";
import DocumentLang from "@/components/DocumentLang";

export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined): string {
  const text = Array.isArray(value) ? value[0] : value;
  return (text ?? "").trim().slice(0, 200);
}

const COPY = {
  en: { eyebrow: "Show this screen", address: "Address", confirmation: "Confirmation", phone: "Phone", done: "Done" },
  es: { eyebrow: "Muestra esta pantalla", address: "Dirección", confirmation: "Confirmación", phone: "Teléfono", done: "Listo" },
  he: { eyebrow: "\u05d4\u05e6\u05d9\u05d2\u05d5 \u05d0\u05ea \u05d4\u05de\u05e1\u05da \u05d4\u05d6\u05d4", address: "\u05db\u05ea\u05d5\u05d1\u05ea", confirmation: "\u05d0\u05d9\u05e9\u05d5\u05e8", phone: "\u05d8\u05dc\u05e4\u05d5\u05df", done: "\u05e1\u05d9\u05d5\u05dd" },
} as const;

/** Large booking details to show a driver or front desk. */
export default async function ShowCardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const lang = pageLang(Array.isArray(params.lang) ? params.lang[0] : params.lang);
  const copy = COPY[lang];
  const title = one(params.title);
  const address = one(params.address);
  const conf = one(params.conf);
  const phone = one(params.phone);
  return (
    <main lang={lang} dir={lang === "he" ? "rtl" : "ltr"} className="wg-show-card mx-auto flex min-h-screen max-w-xl flex-col justify-center bg-white px-6 py-10 text-[#111111] dark:bg-[#111827] dark:text-white">
      <DocumentLang lang={lang} dir={lang === "he" ? "rtl" : "ltr"} />
      <p className="text-xs font-bold uppercase tracking-widest text-[#5A544E] dark:text-stone-300">{copy.eyebrow}</p>
      {title && <h1 className="mt-4 text-4xl font-extrabold leading-tight">{title}</h1>}
      {address && <section className="mt-6 border-t border-[#E5DFD6] dark:border-stone-600 pt-4"><p className="text-xs font-bold uppercase tracking-wide text-[#5A544E] dark:text-stone-300">{copy.address}</p><p className="mt-1 text-2xl font-semibold leading-8">{address}</p></section>}
      {conf && <section className="mt-6 border-t border-[#E5DFD6] dark:border-stone-600 pt-4"><p className="text-xs font-bold uppercase tracking-wide text-[#5A544E] dark:text-stone-300">{copy.confirmation}</p><p className="mt-1 font-mono text-3xl font-extrabold tracking-wide">{conf}</p></section>}
      {phone && <section className="mt-6 border-t border-[#E5DFD6] dark:border-stone-600 pt-4"><p className="text-xs font-bold uppercase tracking-wide text-[#5A544E] dark:text-stone-300">{copy.phone}</p><p className="mt-1 text-2xl font-semibold">{phone}</p></section>}
      <Link href="/account" className="mt-10 inline-flex min-h-12 items-center justify-center rounded-xl bg-[#14213D] px-4 text-base font-bold text-white">{copy.done}</Link>
    </main>
  );
}
