// A LEGAL DOCUMENT, NOT JUST A TITLE. This page named a business by whichever
// domain a visitor was actually on used to be true only of the tab title;
// the body below named the kosher brand outright regardless. A policy that
// names the wrong company is not a small typo — it is the document a
// visitor reads to find out who they are agreeing with. Prerendering a
// single static page cannot answer "which brand asked", so this page is
// rendered per request instead.
//
// The itineraries domain's signed-out visitors with no query string get a
// prerendered twin of this page instead (lib/static-variants.ts), built for that
// one brand; this one still answers everybody else.
export const dynamic = "force-dynamic";

import TermsView, { termsMetadata } from "@/components/page-views/TermsView";
import { currentBrand } from "@/lib/site-brand";

export async function generateMetadata() {
  return termsMetadata(await currentBrand());
}

export default async function TermsOfUsePage({ searchParams }: { searchParams: Promise<{ app?: string }> }) {
  const [query, brand] = await Promise.all([searchParams, currentBrand()]);
  return <TermsView brand={brand} inApp={query.app === "1"} />;
}
