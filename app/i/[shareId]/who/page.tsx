import { notFound } from "next/navigation";
import WhoView, { whoMetadata } from "@/components/page-views/WhoView";
import { travelerCodesEnabled } from "@/lib/traveler-identity";
import { currentBrand } from "@/lib/site-brand";
import { whoLang } from "@/lib/who-copy";

// The page itself. A signed-out visitor with no query string (or ?lang= only)
// is given the prerendered copy with the door filled in (lib/static-variants.ts,
// whoTemplateFor); this runs for everybody else. The markup is in WhoView.
export async function generateMetadata() {
  return whoMetadata(await currentBrand());
}
export const dynamic = "force-dynamic";

export default async function WhoPage({ params, searchParams }: { params: Promise<{ shareId: string }>; searchParams: Promise<{ lang?: string }> }) {
  if (!travelerCodesEnabled()) notFound();
  const { shareId } = await params;
  // ?lang=es or ?lang=he from the trip link; English otherwise.
  return <WhoView shareId={shareId} lang={whoLang((await searchParams).lang)} />;
}
