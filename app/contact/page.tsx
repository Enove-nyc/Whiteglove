import ContactView, { contactMetadata } from "@/components/page-views/ContactView";
import { currentBrand } from "@/lib/site-brand";

// The page itself. A visitor with no query string and no cookie is sent to its
// prerendered twin first (lib/static-variants.ts); this runs for everybody else
// (?app=1 inside the app, ?reason= from a feedback link).
export async function generateMetadata() {
  return contactMetadata(await currentBrand());
}

export default async function ContactPage({ searchParams }: { searchParams: Promise<{ app?: string; reason?: string }> }) {
  const [query, brand] = await Promise.all([searchParams, currentBrand()]);
  return <ContactView brand={brand} query={query} />;
}
