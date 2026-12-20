import OfflineView from "@/components/page-views/OfflineView";

// Served by the service worker (public/sw.js) when a page isn't already
// saved on the phone and there's no connection to fetch it fresh. The markup is
// in components/page-views/OfflineView.tsx, shared with its prerendered twin
// (lib/static-variants.ts), which the Worker answers without loading Next.
export default function OfflinePage() {
  return <OfflineView />;
}
