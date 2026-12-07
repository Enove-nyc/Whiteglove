import { headers } from "next/headers";
import BookingSupport from "@/components/BookingSupport";
import DuffelModeBanner from "@/components/DuffelModeBanner";
import { inspectConfiguredDuffelToken } from "@/lib/duffel-token";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Private flight booking | White Glove Itineraries",
  robots: { index: false, follow: false },
};

export default async function PrivateBookingLayout({ children }: { children: React.ReactNode }) {
  const mode = inspectConfiguredDuffelToken(await headers());
  return (
    <div className="mx-auto max-w-5xl px-5 py-12 sm:px-8">
      <DuffelModeBanner mode={mode} />
      <div className="mt-6">{children}</div>
      <BookingSupport />
    </div>
  );
}
