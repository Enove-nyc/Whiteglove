import AssistantView, { assistantMetadata } from "@/components/page-views/AssistantView";
import { currentBrand } from "@/lib/site-brand";

// The page itself. A visitor with no query string and no cookie is sent to its
// prerendered twin first (lib/static-variants.ts); this runs for everybody else
// (a question handed over by the corner assistant arrives as ?ask=).
export async function generateMetadata() {
  return assistantMetadata(await currentBrand());
}

export default async function AssistantPage({
  searchParams,
}: {
  // `ask` carries a question handed over by the site assistant in the corner.
  // Read here on the server so the panel opens already asking it — one render,
  // no flicker, and no difference between what the server drew and what the
  // browser draws.
  searchParams: Promise<{ ask?: string | string[]; context?: string | string[]; prefill?: string | string[] }>;
}) {
  const [asked, brand] = await Promise.all([searchParams, currentBrand()]);
  const initialAsk = (Array.isArray(asked.ask) ? asked.ask[0] : asked.ask ?? "").replace(/\s+/g, " ").trim().slice(0, 500);
  const prefill = (Array.isArray(asked.prefill) ? asked.prefill[0] : asked.prefill ?? "").replace(/\s+/g, " ").trim().slice(0, 500);
  const context = (Array.isArray(asked.context) ? asked.context[0] : asked.context ?? "").replace(/\s+/g, " ").trim().slice(0, 500);
  return <AssistantView brand={brand} initialAsk={initialAsk} prefill={prefill} context={context} />;
}
