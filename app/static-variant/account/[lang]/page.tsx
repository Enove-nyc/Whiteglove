import { notFound } from "next/navigation";
import AccountShellView from "@/components/page-views/AccountShellView";
import { pageMetadata } from "@/lib/seo";

export function generateStaticParams() {
  return [{ lang: "es" }, { lang: "he" }];
}

export function generateMetadata() {
  return pageMetadata({
    brand: "itineraries",
    title: "Your account | White Glove Itineraries",
    description: "Your saved route, itineraries and account settings.",
    path: "/account",
    noIndex: true,
  });
}

export default async function AccountVariantLangPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (lang !== "es" && lang !== "he") notFound();
  return <div lang={lang} dir={lang === "he" ? "rtl" : "ltr"}><AccountShellView lang={lang} /></div>;
}
