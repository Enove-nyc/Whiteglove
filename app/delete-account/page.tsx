import { cookies } from "next/headers";
import DeleteAccountPanel from "@/components/DeleteAccountPanel";
import DeleteAccountView from "@/components/page-views/DeleteAccountView";
import { accountCookieName, getCurrentAccountSummary } from "@/lib/account-store";
import { pageMetadata } from "@/lib/seo";
import { currentBrand } from "@/lib/site-brand";
import LocalizedDeleteAccount from "@/components/page-views/LocalizedDeleteAccount";
import { privacyLang } from "@/lib/privacy-lang";

// Who is signed in decides what this page offers, so it is rendered per request.
export const dynamic = "force-dynamic";

/** The address Google Play's data-deletion field points to. */
export async function generateMetadata() {
  // The app this page serves is White Glove Itineraries on either domain.
  const brand = await currentBrand();
  return pageMetadata({
    brand,
    title: "Delete your account and data — White Glove Itineraries",
    description: "How to delete your White Glove Itineraries account, trip messages, photos, voice notes and notification settings.",
    path: "/delete-account",
  });
}

export default async function DeleteAccountPage({ searchParams }: { searchParams?: Promise<{ lang?: string }> }) {
  const pageLang = privacyLang((await searchParams)?.lang);
  const account = await getCurrentAccountSummary((await cookies()).get(accountCookieName())?.value).catch(() => null);
  const panel = account ? <DeleteAccountPanel email={account.email} /> : undefined;
  if (pageLang !== "en") return <LocalizedDeleteAccount lang={pageLang} signedInPanel={panel} />;
  return <DeleteAccountView signedInPanel={panel} />;
}
