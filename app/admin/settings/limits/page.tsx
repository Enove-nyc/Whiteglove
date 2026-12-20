import Link from "next/link";
import PlanLimitsForm from "@/components/PlanLimitsForm";
import { getLimitOverridesFresh, limitsStoreAvailable } from "@/lib/account-limits-store";
import { PageHeader } from "@/components/ui/PageHeader";

export const dynamic = "force-dynamic";

export default async function PlanLimitsSettings() {
  const current = await getLimitOverridesFresh();

  return (
    <>
      <header>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <PageHeader eyebrow="White Glove admin" title="Limits" />
            <p className="mt-4 max-w-2xl text-sm leading-6 text-stone-600">Regular and Pro accounts may keep two saved itineraries at a time. Existing trips above the limit remain available to open and edit.</p>
          </div>
          <Link
            href="/admin/settings"
            className="border border-[var(--gold)] px-4 py-3 text-xs font-bold uppercase tracking-[0.12em] text-[var(--navy)]"
          >
            Settings
          </Link>
        </div>
      </header>

      <section className="mt-8 rounded-lg border border-[var(--gold-light)] bg-white p-5">
        <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">How the week is counted</h2>
        <p className="mt-3 text-sm leading-6 text-stone-600">
          A rolling seven days, not a calendar week — so nobody has to wait until Sunday, and nobody gets two copies by
          printing late on Saturday and again on Sunday morning. Reopening the same trip within half an hour does not
          count twice: a printer jams, a tab closes, and charging a week&rsquo;s allowance for a page nobody got out of
          the printer would read as a fault rather than a rule.
        </p>
        <p className="mt-3 text-sm leading-6 text-stone-600">
          If the private store cannot be reached, the copy is allowed through. Somebody standing at a printer being
          told no for a reason that has nothing to do with them is a worse outcome than one extra copy.
        </p>
      </section>

      <details className="mt-6 rounded-xl border p-4"><summary className="cursor-pointer font-semibold">Advanced print and legacy limits</summary><p className="mt-2 text-sm text-stone-600">The two-itinerary limit is enforced separately for every account. These historical settings do not override it.</p><PlanLimitsForm current={current} storeReady={limitsStoreAvailable()} /></details>
    </>
  );
}
