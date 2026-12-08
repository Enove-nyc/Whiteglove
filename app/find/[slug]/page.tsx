import FindView, { findMetadata, findSlugs } from "@/components/page-views/FindView";
import { currentBrand } from "@/lib/site-brand";

// The page itself. A visitor with no query string and no cookie is sent to its
// prerendered twin first (lib/static-variants.ts); this runs for everybody else
// (a search carried in the address, such as ?to=Paris).
export function generateStaticParams() {
  return findSlugs().map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const [{ slug }, brand] = await Promise.all([params, currentBrand()]);
  return findMetadata(slug, brand);
}

export default async function FindPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { slug } = await params;
  const query = await searchParams;
  const first = (key: string) => { const v = query[key]; return (Array.isArray(v) ? v[0] : v)?.slice(0, 80) || undefined; };
  const prefill = { from: first("from"), to: first("to"), depart: first("depart"), ret: first("return"), destination: first("destination") };
  return <FindView slug={slug} prefill={prefill} />;
}
