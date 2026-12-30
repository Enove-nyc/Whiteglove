import { headers } from "next/headers";
import { notFound } from "next/navigation";
import ErrorTestTrigger from "@/components/ErrorTestTrigger";
import { isPreviewErrorTestAllowed } from "@/lib/preview-error-test";
import { getWgiSetting } from "@/lib/wgi-config";
import type { UiLang } from "@/lib/ui-i18n";

export const dynamic = "force-dynamic";

export default async function PreviewErrorTestPage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!isPreviewErrorTestAllowed(getWgiSetting("WGI_PREVIEW_ERROR_TEST"), host)) {
    notFound();
  }
  const params = await searchParams;
  const raw = params?.lang;
  const lang: UiLang = raw === "es" || raw === "he" ? raw : "en";
  return <ErrorTestTrigger lang={lang} dir={lang === "he" ? "rtl" : "ltr"} />;
}
