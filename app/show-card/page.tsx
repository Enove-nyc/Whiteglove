import Link from "next/link";

export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined): string {
  const text = Array.isArray(value) ? value[0] : value;
  return (text ?? "").trim().slice(0, 200);
}

/** Large booking details to show a driver or front desk. */
export default async function ShowCardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const title = one(params.title);
  const address = one(params.address);
  const conf = one(params.conf);
  const phone = one(params.phone);
  return (
    <main className="wg-show-card mx-auto flex min-h-screen max-w-xl flex-col justify-center bg-white px-6 py-10 text-[#111111] dark:bg-[#111827] dark:text-white">
      <p className="text-xs font-bold uppercase tracking-widest text-[#5A544E] dark:text-stone-300">Show this screen</p>
      {title && <h1 className="mt-4 text-4xl font-extrabold leading-tight">{title}</h1>}
      {address && <section className="mt-6 border-t border-[#E5DFD6] dark:border-stone-600 pt-4"><p className="text-xs font-bold uppercase tracking-wide text-[#5A544E] dark:text-stone-300">Address</p><p className="mt-1 text-2xl font-semibold leading-8">{address}</p></section>}
      {conf && <section className="mt-6 border-t border-[#E5DFD6] dark:border-stone-600 pt-4"><p className="text-xs font-bold uppercase tracking-wide text-[#5A544E] dark:text-stone-300">Confirmation</p><p className="mt-1 font-mono text-3xl font-extrabold tracking-wide">{conf}</p></section>}
      {phone && <section className="mt-6 border-t border-[#E5DFD6] dark:border-stone-600 pt-4"><p className="text-xs font-bold uppercase tracking-wide text-[#5A544E] dark:text-stone-300">Phone</p><p className="mt-1 text-2xl font-semibold">{phone}</p></section>}
      <Link href="/account" className="mt-10 inline-flex min-h-12 items-center justify-center rounded-xl bg-[#14213D] px-4 text-base font-bold text-white">Done</Link>
    </main>
  );
}
