import type { MetadataRoute } from "next";
import { isGuidePath } from "@/lib/guide-paths";
import { currentBrand } from "@/lib/site-brand";
import { BRAND_ORIGIN } from "@/lib/site-brand-core";
import { isPublicPage, isKosherDiscoveryPage, isItineraryTemplateCatalogue } from "@/lib/public-access";
import { publicPaths } from "@/lib/site-map";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const brand=await currentBrand();
  const origin=new URL(BRAND_ORIGIN[brand]);
  if (!origin) return [];

  const { getVacationDestinations } = await import("@/lib/vacation-destinations-view");
  return publicPaths(await getVacationDestinations())
    .filter(({ path }) => brand !== "kosher" || (path !== "/android-beta" && !isItineraryTemplateCatalogue(path)))
    .filter(({ path }) => brand==="kosher" ? (isGuidePath(path)&&!path.startsWith("/alerts"))||isKosherDiscoveryPage(path)||isPublicPage(path) : !isGuidePath(path)&&isPublicPage(path))
    .map(({ path, priority, changeFrequency }) => ({
      url: new URL(path, origin).toString(),
      changeFrequency,
      priority,
    }));
}
