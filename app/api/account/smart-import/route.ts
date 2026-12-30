import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { accountCookieName, getCurrentAccountData } from "@/lib/account-store";
import { rateLimit } from "@/lib/rate-limit";
import { sameOrigin } from "@/lib/secure-access";
import { extractSmartImport } from "@/lib/smart-import";
import { readImportDataUrl } from "@/data/smart-import-files";
import { importErrorFor, resolveImportLang } from "@/lib/smart-import-errors";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(request: NextRequest) {
  const reqLang = resolveImportLang({
    cookieLang: request.cookies.get("wg_lang")?.value,
    acceptLanguage: request.headers.get("accept-language"),
  });
  if (!sameOrigin(request)) {
    return NextResponse.json(
      { error: importErrorFor("sameOrigin", reqLang), errorCode: "sameOrigin", lang: reqLang },
      { status: 403 },
    );
  }
  const cookieStore = await cookies();
  const baseLang = resolveImportLang({
    cookieLang: cookieStore.get("wg_lang")?.value ?? request.cookies.get("wg_lang")?.value,
    acceptLanguage: request.headers.get("accept-language"),
  });
  const account = await getCurrentAccountData(cookieStore.get(accountCookieName())?.value);
  if (!account) {
    const fallback = "Please log in first.";
    return NextResponse.json(
      { error: importErrorFor("loginRequired", baseLang) || fallback, errorCode: "loginRequired", lang: baseLang },
      { status: 401 },
    );
  }

  const flood = await rateLimit(`smart-import:${account.email}`, { limit: 20, windowSeconds: 3600 });
  if (!flood.ok) {
    return NextResponse.json(
      { error: importErrorFor("rateLimited", baseLang), errorCode: "rateLimited", lang: baseLang },
      { status: 429, headers: { "retry-after": String(Math.max(1, flood.retryAfter)) } },
    );
  }

  const body = (await request.json().catch(() => null)) as
    | { text?: string; fileDataUrl?: string; pdfDataUrl?: string; lang?: string }
    | null;
  const lang = resolveImportLang({
    bodyLang: typeof body?.lang === "string" ? body.lang : null,
    cookieLang: cookieStore.get("wg_lang")?.value,
    acceptLanguage: request.headers.get("accept-language"),
  });
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  const fileDataUrl =
    typeof body?.fileDataUrl === "string" ? body.fileDataUrl : typeof body?.pdfDataUrl === "string" ? body.pdfDataUrl : "";

  if (!text && !fileDataUrl) {
    return NextResponse.json(
      { error: importErrorFor("emptyInput", lang), errorCode: "emptyInput", lang },
      { status: 400 },
    );
  }

  let file;
  if (fileDataUrl) {
    const read = readImportDataUrl(fileDataUrl);
    if ("error" in read) {
      return NextResponse.json(
        { error: importErrorFor(read.errorCode, lang), errorCode: read.errorCode, lang },
        { status: read.errorCode === "tooLarge" ? 413 : 400 },
      );
    }
    file = read.file;
  }

  const result = await extractSmartImport({ text: text || undefined, file });
  if (result.items.length === 0 && result.warnings.length === 0) {
    return NextResponse.json({
      items: [],
      warnings: [],
      error: importErrorFor("noBookingFound", lang),
      errorCode: "noBookingFound",
      lang,
    });
  }
  return NextResponse.json(result);
}
