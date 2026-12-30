/**
 * Credited Wikimedia Commons destination photos for the trip header.
 * Mirrors the companion app's src/lib/trips/destination-photos.ts using the
 * already-bundled local WebP files in public/photos/ and credits in
 * data/public-photo-credits.ts (/terms#photo-credits).
 *
 * Returns null when no destination matches so the header falls back cleanly
 * to the espresso #2E211A surface with subtle arc decoration.
 */

export type TripDestinationPhoto = {
  id: string;
  src: string;
  width: number;
  height: number;
  creditAuthor: string;
  creditLicense: string;
  creditLabel: string;
  termsHref: string;
};

type PhotoEntry = TripDestinationPhoto & {
  aliases: readonly string[];
};

const DESTINATION_PHOTOS: readonly PhotoEntry[] = [
  {
    id: "home-lake-como",
    src: "/photos/home-lake-como-1200.webp",
    width: 1200,
    height: 800,
    creditAuthor: "Ray in Manila",
    creditLicense: "CC BY 2.0",
    creditLabel: "Ray in Manila · CC BY 2.0",
    termsHref: "/terms#photo-credits",
    aliases: ["lake como", "como", "bellagio", "varenna", "menaggio", "lago de como", "lago di como", "אגם קומו", "קומו", "בלאג'יו"],
  },
  {
    id: "home-rome",
    src: "/photos/homepage/things-to-do.webp",
    width: 1200,
    height: 800,
    creditAuthor: "Tournasol7",
    creditLicense: "CC BY-SA 4.0",
    creditLabel: "Tournasol7 · CC BY-SA 4.0",
    termsHref: "/terms#photo-credits",
    aliases: ["rome", "roma", "colosseum", "vatican", "italy", "italia", "florence", "firenze", "venice", "venezia", "milan", "milano", "רומא", "איטליה", "פירנצה", "ונציה", "מילאנו"],
  },
  {
    id: "home-heritage",
    src: "/photos/homepage/heritage.webp",
    width: 1200,
    height: 800,
    creditAuthor: "Wikimedia Commons",
    creditLicense: "CC BY-SA",
    creditLabel: "Wikimedia Commons · CC BY-SA",
    termsHref: "/terms#photo-credits",
    aliases: ["jerusalem", "yerushalayim", "israel", "tel aviv", "prague", "praha", "vienna", "wien", "budapest", "ירושלים", "ישראל", "תל אביב", "פראג", "וינה", "בודפשט"],
  },
  {
    id: "home-where-to-stay",
    src: "/photos/homepage/where-to-stay.webp",
    width: 1200,
    height: 800,
    creditAuthor: "Wikimedia Commons",
    creditLicense: "CC BY-SA",
    creditLabel: "Wikimedia Commons · CC BY-SA",
    termsHref: "/terms#photo-credits",
    aliases: ["paris", "france", "london", "england", "uk", "barcelona", "madrid", "spain", "lisbon", "lisboa", "portugal", "switzerland", "lucerne", "zurich", "geneva", "פריז", "צרפת", "לונדון", "ברצלונה", "מדריד", "ליסבון", "שווייץ", "לוצרן", "ציריך"],
  },
];

export function destinationPhotoFor(title?: string | null): TripDestinationPhoto | null {
  const hay = (title ?? "").trim().toLowerCase();
  if (!hay) return null;
  for (const entry of DESTINATION_PHOTOS) {
    if (entry.aliases.some((alias) => hay.includes(alias))) {
      return {
        id: entry.id,
        src: entry.src,
        width: entry.width,
        height: entry.height,
        creditAuthor: entry.creditAuthor,
        creditLicense: entry.creditLicense,
        creditLabel: entry.creditLabel,
        termsHref: entry.termsHref,
      };
    }
  }
  return null;
}
