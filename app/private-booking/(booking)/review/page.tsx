import { headers } from "next/headers";
import PreviewMockReview from "@/components/PreviewMockReview";
import { inspectConfiguredDuffelToken } from "@/lib/duffel-token";
import { isPreviewBookingHost } from "@/lib/private-booking";

export default async function PrivateFlightReview({ searchParams }: { searchParams?: Promise<{ mock?: string }> }) {
  const h = await headers();
  const mock = (await searchParams)?.mock === "1" && isPreviewBookingHost(h);
  if (mock) return <PreviewMockReview />;
  const FlightReview = (await import("@/components/FlightReview")).default;
  const token = inspectConfiguredDuffelToken(h);
  return <FlightReview backHref="/private-booking" privateBooking testMode={token.kind === "test"} />;
}
