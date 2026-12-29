import { pageMetadata } from "@/lib/seo";
import TripAppShellClient from "@/components/companion/TripAppShellClient";

export function generateMetadata() {
  return {
    ...pageMetadata({
      brand: "itineraries",
      title: "Your trip | White Glove Itineraries",
      description: "The trip in your pocket — a day at a time, with a travel wallet kept for when there is no signal.",
      path: "/t",
      noIndex: true,
    }),
    referrer: "no-referrer" as const,
  };
}

export const dynamic = "force-static";

export default function TripAppShellPage() {
  return <TripAppShellClient lang="en" />;
}
