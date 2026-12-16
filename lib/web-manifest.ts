import type { MetadataRoute } from "next";
import type { SiteBrand } from "./site-brand-core";

/**
 * The install manifest for each front door. app/manifest.ts serves it per
 * request; the build also writes the itineraries one into the static assets
 * (scripts/prerendered-assets.ts), so a browser's manifest request is answered
 * by Cloudflare without running the Worker. Same object, same bytes.
 */
export function webManifest(brand: SiteBrand): MetadataRoute.Manifest {
  const itineraries = brand === "itineraries";
  return {
    name: itineraries ? "White Glove Itineraries" : "White Glove Kosher Travel",
    short_name: "White Glove",
    description: itineraries
      ? "Open your itinerary, travel wallet, and trip group chat."
      : "Kosher food, destinations, shuls and practical travel information while you travel.",
    ...(itineraries ? { id: "/" } : {}),
    start_url: itineraries ? "/app" : "/travel",
    display: "standalone",
    background_color: "#15204A",
    theme_color: "#15204A",
    orientation: "portrait",
    categories: ["travel", "lifestyle"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
