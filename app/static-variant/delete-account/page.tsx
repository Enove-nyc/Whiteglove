import DeleteAccountView from "@/components/page-views/DeleteAccountView";
import { pageMetadata } from "@/lib/seo";

// Prerendered twin of /delete-account for signed-out visitors (lib/static-variants.ts).
export function generateMetadata() {
  return pageMetadata({
    brand: "itineraries",
    title: "Delete your account and data — White Glove Itineraries",
    description: "How to delete your White Glove Itineraries account, trip messages, photos, voice notes and notification settings.",
    path: "/delete-account",
  });
}

export default function DeleteAccountVariantPage() {
  return <DeleteAccountView />;
}
