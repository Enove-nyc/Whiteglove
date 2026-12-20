import type { MetadataRoute } from "next";
import { currentBrand } from "@/lib/site-brand";
import { webManifest } from "@/lib/web-manifest";

// Invitations open in the browser; users may also install the companion on their Home Screen.
// The object lives in lib/web-manifest.ts: the build also writes the
// itineraries copy into the static assets (scripts/prerendered-assets.ts).
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  return webManifest(await currentBrand());
}
