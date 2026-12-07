import { headers } from "next/headers";
import AreaGate from "@/components/AreaGate";
import DuffelModeBanner from "@/components/DuffelModeBanner";
import { inspectConfiguredDuffelToken } from "@/lib/duffel-token";

// The Duffel tools belong to the "money" area: this is the one screen on the
// site that can take a card and issue a ticket, so it sits with the earnings
// and finances rather than with the content.
export default async function Layout({ children }: { children: React.ReactNode }) {
  const mode = inspectConfiguredDuffelToken(await headers());
  return (
    <AreaGate area="money">
      <div className="mx-auto max-w-5xl px-5 pt-8 sm:px-8">
        <DuffelModeBanner mode={mode} />
      </div>
      {children}
    </AreaGate>
  );
}
