import FindView, { findMetadata, findSlugs } from "@/components/page-views/FindView";

// Prerendered twin of /find/[slug] for signed-out visitors (lib/static-variants.ts).
export const dynamicParams = false;

export function generateStaticParams() {
  return findSlugs().map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  return findMetadata((await params).slug, "itineraries");
}

export default async function FindVariantPage({ params }: { params: Promise<{ slug: string }> }) {
  return <FindView slug={(await params).slug} />;
}
