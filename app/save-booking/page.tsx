import SaveBookingClient from "@/components/SaveBookingClient";

export const metadata = { title: "Save a booking — White Glove Itineraries", robots: { index: false, follow: false } };

/** Landing page for the bookmarklet and the Chrome extension (D-07, F-060). */
export default function SaveBookingPage() {
  return <SaveBookingClient />;
}
