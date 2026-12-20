import { handlePlacesSearch } from "@/lib/quick-add-routes";

export const dynamic = "force-dynamic";

/** GET /api/places/search — OpenStreetMap Nominatim proxy for quick add. The Worker answers this itself (lib/light-api.ts). */
export async function GET(request: Request) {
  return handlePlacesSearch(request);
}
