import { notFound } from "next/navigation";
import AppUtilityHeader from "@/components/companion/AppUtilityHeader";
import WhoAreYou from "@/components/identity/WhoAreYou";
import { travelerCodesEnabled } from "@/lib/traveler-identity";
import { pageMetadata } from "@/lib/seo";
import { currentBrand } from "@/lib/site-brand";

export async function generateMetadata() {
  const brand = await currentBrand();
  return { ...pageMetadata({ title: brand === "itineraries" ? "Who are you? — White Glove Itineraries" : "Who are you?", description: "Open your trip with your personal code.", path: "/who", noIndex: true }), referrer: "no-referrer" as const };
}
export const dynamic = "force-dynamic";

export default async function WhoPage({ params }: { params: Promise<{ shareId: string }> }) {
  if (!travelerCodesEnabled()) notFound();
  const { shareId } = await params;
  return <main className="min-h-dvh bg-[#f5f6f9]">
    <AppUtilityHeader title="Your trip" />
    <div className="mx-auto max-w-lg px-5 py-6"><WhoAreYou shareId={shareId} /></div>
  </main>;
}
