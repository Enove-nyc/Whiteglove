import { BRAND_CONTACT_EMAIL, BRAND_NAME, BRAND_ORIGIN } from "@/lib/site-brand-core";

export const ITINERARIES_TITLE = "Book Flights, Hotels and More | White Glove Itineraries";
export const ITINERARIES_DESCRIPTION = "Book flights, hotels and more with our travel partners, then keep every booking and travel document together in your trip, with the companion app for everyone traveling.";

/** Public product facts only; never read sessions, trip stores or customer documents. */
export function itinerariesStructuredData() {
  const origin = BRAND_ORIGIN.itineraries;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${origin}/#organization`,
        name: BRAND_NAME.itineraries,
        url: `${origin}/`,
        email: BRAND_CONTACT_EMAIL.itineraries,
        description: ITINERARIES_DESCRIPTION,
        contactPoint: {
          "@type": "ContactPoint",
          contactType: "customer service",
          email: BRAND_CONTACT_EMAIL.itineraries,
          url: `${origin}/contact`,
        },
      },
      {
        "@type": "WebSite",
        "@id": `${origin}/#website`,
        name: BRAND_NAME.itineraries,
        url: `${origin}/`,
        description: ITINERARIES_DESCRIPTION,
        inLanguage: "en",
        publisher: { "@id": `${origin}/#organization` },
      },
    ],
  };
}
