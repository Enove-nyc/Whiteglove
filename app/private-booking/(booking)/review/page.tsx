import { headers } from "next/headers";
import FlightReview from "@/components/FlightReview";
import PreviewReviewSeed from "@/components/PreviewReviewSeed";
import { inspectConfiguredDuffelToken } from "@/lib/duffel-token";
import { isPreviewBookingHost } from "@/lib/private-booking";

export default async function PrivateFlightReview({ searchParams }: { searchParams?: Promise<{ mock?: string }> }) {
  const h = await headers();
  const mock = (await searchParams)?.mock === "1" && isPreviewBookingHost(h);
  const token = inspectConfiguredDuffelToken(h);
  const review = <FlightReview backHref="/private-booking" privateBooking testMode={token.kind === "test"} />;
  if (mock) return <PreviewReviewSeed>{review}</PreviewReviewSeed>;
  return review;
}
