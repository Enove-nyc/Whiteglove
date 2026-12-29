import Link from "next/link";
import { getDashboardStats, getGrowthEventStats, getSampleTemplateStats } from "@/lib/site-analytics";
import { hasAccountStorage, listAllAccounts } from "@/lib/account-store";
import { withoutQaTestAccounts } from "@/lib/qa-test-account";
import { PageHeader } from "@/components/ui/PageHeader";

export const dynamic = "force-dynamic";
const card = "rounded-xl border border-[var(--gold-light)] bg-white p-4";
function Metric({ title, value }: { title: string; value: number | string | undefined }) {
  return <div className={card}><dt className="text-sm text-stone-600">{title}</dt><dd className="mt-1 text-2xl font-semibold tabular-nums text-[var(--navy)]">{value ?? "Unavailable"}</dd></div>;
}

export default async function ItineraryGrowth() {
  const [traffic, events, templates, accounts] = await Promise.all([
    getDashboardStats().catch(() => null), getGrowthEventStats(7).catch(() => null), getSampleTemplateStats().catch(() => null),
    hasAccountStorage() ? listAllAccounts().then((all) => withoutQaTestAccounts(all)).catch(() => null) : Promise.resolve(null),
  ]);
  const cutoff = new Date().getTime() - 7 * 86_400_000;
  const sources = events && [
    { title: "Search engines", count: events.source_search }, { title: "Direct or unknown", count: events.source_direct },
    { title: "Social media", count: events.source_social }, { title: "Shared template links", count: events.source_shared }, { title: "Other websites", count: events.source_other },
  ];
  return <div className="space-y-8 pb-10">
    <header><PageHeader eyebrow="White Glove Itineraries" title="Growth" /><p className="mt-2 text-sm text-stone-600">See how travelers discover the site and turn templates into their own trips.</p></header>
    <section><h2 className="mb-3 text-lg font-semibold text-[var(--navy)]">Customer and trip activity</h2><dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Metric title="Registered accounts" value={accounts?.length} />
      <Metric title="New accounts · last 7 days" value={accounts?.filter(a => (Date.parse(a.createdAt ?? "") || 0) >= cutoff).length} />
      <Metric title="Saved itineraries now" value={accounts?.reduce((n,a) => n + a.itineraryCount, 0)} />
      <Metric title="Pro accounts now" value={accounts?.filter(a => a.plan === "pro").length} />
    </dl><p className="mt-2 text-xs text-stone-600">These are current account totals, not a historical conversion rate. <Link href="/admin/accounts" className="underline">Manage customers →</Link></p></section>
    <section><h2 className="mb-3 text-lg font-semibold text-[var(--navy)]">Website activity · last 7 days</h2><dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Metric title="Browser sessions measured" value={events?.session} /><Metric title="Returning browser sessions" value={events?.returning_session} /><Metric title="App installs reported" value={events?.app_install} /><Metric title="Page views today" value={traffic?.configured ? traffic.visitsToday : undefined} />
    </dl><p className="mt-2 text-xs text-stone-600">Session counts start with this release and are estimates, not distinct people. Install events are only available on browsers that report them.</p></section>
    <section><h2 className="mb-3 text-lg font-semibold text-[var(--navy)]">Traffic sources · last 7 days</h2>{sources ? <ul className="space-y-2">{sources.sort((a,b) => b.count-a.count).map(source => <li key={source.title} className={`${card} flex justify-between gap-3 text-sm`}><span>{source.title}</span><strong className="tabular-nums">{source.count}</strong></li>)}</ul> : <p className="text-sm text-stone-600">Traffic reporting is unavailable.</p>}</section>
    <section><h2 className="mb-3 text-lg font-semibold text-[var(--navy)]">Template views and copies</h2><p className="mb-3 text-xs text-stone-600">Views include earlier traffic. Copies count successful copies after tracking began, so they are not a matched conversion cohort.</p>{templates ? <ul className="space-y-2">{[...templates].sort((a,b) => b.copies-a.copies || b.views-a.views).map(template => <li key={template.title} className={`${card} flex flex-wrap justify-between gap-2 text-sm`}><span>{template.title}</span><span className="tabular-nums text-stone-600">{template.views} views · {template.copies} copies</span></li>)}</ul> : <p className="text-sm text-stone-600">Template reporting is unavailable.</p>}</section>
  </div>;
}
