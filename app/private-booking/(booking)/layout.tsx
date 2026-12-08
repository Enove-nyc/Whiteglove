import { headers } from "next/headers";
import DuffelModeBanner from "@/components/DuffelModeBanner";
import { inspectConfiguredDuffelToken } from "@/lib/duffel-token";

/** Shown after the password gate. The access and reset pages stay outside this group. */
export default async function BookingDeskLayout({ children }: { children: React.ReactNode }) {
  const mode = inspectConfiguredDuffelToken(await headers());
  return (
    <>
      <DuffelModeBanner mode={mode} />
      <div className="mt-6">{children}</div>
    </>
  );
}
