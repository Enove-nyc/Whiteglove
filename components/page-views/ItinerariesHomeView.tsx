import ItinerariesHome from "@/components/ItinerariesHome";
import StandaloneAppRedirect from "@/components/StandaloneAppRedirect";
import StructuredData from "@/components/StructuredData";
import { ITINERARIES_DESCRIPTION, ITINERARIES_TITLE, itinerariesStructuredData } from "@/lib/itineraries-discovery";
import { pageMetadata } from "@/lib/seo";

/** The itineraries domain's front door, signed out. Shared by the page and its prerendered twin. */
export function itinerariesHomeMetadata() {
  return pageMetadata({
    title: ITINERARIES_TITLE,
    description: ITINERARIES_DESCRIPTION,
    path: "/",
  });
}

export default function ItinerariesHomeView(props: React.ComponentProps<typeof ItinerariesHome>) {
  return (
    <>
      <StandaloneAppRedirect />
      <StructuredData data={itinerariesStructuredData()} />
      <ItinerariesHome {...props} />
    </>
  );
}
