import DuffelModeBanner from "@/components/DuffelModeBanner";
import FlightReview from "@/components/FlightReview";
import type { DuffelTokenView } from "@/lib/duffel-token";

const MODES = ["live", "test", "blocked", "unavailable"] as const;
type Mode = (typeof MODES)[number];

const VIEW: Record<Mode, DuffelTokenView> = {
  live: { kind: "live", ready: true, testOnly: false, blockedLive: false },
  test: { kind: "test", ready: true, testOnly: true, blockedLive: false },
  blocked: { kind: "missing", ready: false, testOnly: true, blockedLive: true },
  unavailable: { kind: "missing", ready: false, testOnly: true, blockedLive: false },
};

export const dynamicParams = false;

export function generateStaticParams() {
  return MODES.map((mode) => ({ mode }));
}

export const metadata = {
  title: "Private flight booking | White Glove Itineraries",
  robots: { index: false, follow: false },
};

/**
 * Prerendered twin of /private-booking/review. Lives under private-booking so
 * Duffel stays off the public pages. The Worker serves the matching HTML and
 * never sends a visitor to this address (middleware answers 404).
 */
export default async function PrivateBookingReviewTwin({ params }: { params: Promise<{ mode: string }> }) {
  const mode = (await params).mode as Mode;
  const view = VIEW[mode] ?? VIEW.unavailable;
  return (
    <>
      <DuffelModeBanner mode={view} />
      <div className="mt-6">
        <FlightReview backHref="/private-booking" privateBooking testMode={view.kind === "test"} />
      </div>
    </>
  );
}
