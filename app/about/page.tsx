import AboutView, { aboutMetadata } from "@/components/page-views/AboutView";
import { currentBrand } from "@/lib/site-brand";

// The page itself. A visitor with no query string and no cookie is sent to its
// prerendered twin first (lib/static-variants.ts); this runs for everybody else.
export async function generateMetadata() {
  return aboutMetadata(await currentBrand());
}

export default async function AboutPage() {
  return <AboutView siteBrand={await currentBrand()} />;
}
