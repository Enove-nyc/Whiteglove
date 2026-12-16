import { handleQuickAddParse } from "@/lib/quick-add-routes";

export const dynamic = "force-dynamic";

/** POST /api/quick-add/parse — app 2.1.0 AI quick add. The Worker answers this itself (lib/light-api.ts); this is the same logic for any host it leaves to the app. */
export async function POST(request: Request) {
  return handleQuickAddParse(request);
}
