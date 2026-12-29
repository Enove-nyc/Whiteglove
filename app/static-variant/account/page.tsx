import AccountShellView from "@/components/page-views/AccountShellView";
import { pageMetadata } from "@/lib/seo";

// Prerendered signed-in /account shell. Personal fields load in the browser.
export function generateMetadata() {
  return pageMetadata({
    brand: "itineraries",
    title: "Your account | White Glove Itineraries",
    description: "Your saved route, itineraries and account settings.",
    path: "/account",
    noIndex: true,
  });
}

export default function AccountVariantPage() {
  return <AccountShellView lang="en" />;
}
