import JoinView, { joinMetadata } from "@/components/page-views/JoinView";
import { travelerCodesEnabled } from "@/lib/traveler-identity";
import { currentBrand } from "@/lib/site-brand";

// The page itself. A signed-out visitor with no query string (or ?lang= only)
// is sent to its prerendered twin first (lib/static-variants.ts: /join, or
// /join-codes with personal codes on); this runs for everybody else.
export async function generateMetadata() {
  return joinMetadata(await currentBrand());
}

export default async function JoinPage() {
  return <JoinView siteBrand={await currentBrand()} codesOn={travelerCodesEnabled()} />;
}
