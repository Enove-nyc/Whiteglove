import { headers } from "next/headers";
import FlightReview from "@/components/FlightReview";
import { inspectConfiguredDuffelToken } from "@/lib/duffel-token";

export default async function PrivateFlightReview() {
  const token = inspectConfiguredDuffelToken(await headers());
  return <FlightReview backHref="/private-booking" privateBooking testMode={token.kind === "test"} />;
}
