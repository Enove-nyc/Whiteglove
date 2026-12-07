import Link from "next/link";
import AdminNavLink from "@/components/AdminNavLink";
import AccountInvitationsPanel from "@/components/AccountInvitationsPanel";
import { accountInvitationOwner } from "@/lib/account-invitation-owner";
import AdminAccountsTable from "@/components/AdminAccountsTable";
import PlanRequests from "@/components/PlanRequests";
import { listPlanRequests } from "@/lib/account-plan-store";
import { hasAccountStorage, listAllAccounts } from "@/lib/account-store";
import { ADMIN_ACCOUNT_LABELS } from "@/lib/admin-account-plans";
import { PageHeader } from "@/components/ui/PageHeader";

export const dynamic = "force-dynamic";

export default async function AdminAccountsPage({ searchParams }: { searchParams: Promise<{ q?: string; plan?: string; usage?: string }> }) {
  const filters = await searchParams;
  const query = typeof filters.q === "string" ? filters.q.trim().toLowerCase() : "";
  const plan = typeof filters.plan === "string" ? filters.plan : "";
  const usage = typeof filters.usage === "string" ? filters.usage : "";
  const available = hasAccountStorage();
  const mayInvite = Boolean(await accountInvitationOwner());
  const [accounts, requests] = available
    ? await Promise.all([listAllAccounts(), listPlanRequests()])
    : [[], []];
  const verified = accounts.filter((a) => a.verifiedAt).length;
  const visible = accounts.filter(a => (!query || a.email.toLowerCase().includes(query) || a.name?.toLowerCase().includes(query)) && (!plan || (plan === "legacy" ? a.plan === "starter" || a.plan === "one_trip" : a.plan === plan)) && (!usage || (usage === "full" ? a.itineraryCount >= 2 : usage === "empty" ? a.itineraryCount === 0 : a.itineraryCount === 1)));
  // Read once on the server, so "3 days ago" is worked out in one place and no
  // component reaches for a clock while it renders.
  const now = new Date().toISOString();

  return (
    <>
      <header>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <PageHeader eyebrow="White Glove admin" title="Customers" />
            <p className="mt-4 max-w-2xl text-sm leading-6 text-stone-600">Find a customer, manage their Regular or Pro plan, and see how many itineraries they have saved.</p>
          </div>
          <AdminNavLink href="/admin" className="border border-[var(--gold)] px-4 py-3 text-xs font-bold uppercase tracking-[0.12em] text-[var(--navy)]">Home</AdminNavLink>
        </div>
      </header>

      <section className="mt-8">
        {!available ? (
          <div className="border border-[var(--gold-light)] bg-[#FAF8F3] p-8">
            <p className="text-sm leading-7 text-stone-600">The private account store isn&apos;t connected, so there are no accounts to show yet.</p>
          </div>
        ) : (
          <>
            <div className="mb-6 rounded-xl border border-[var(--gold-light)] bg-white p-4">
              <h2 className="font-semibold text-[var(--navy)]">Help a customer</h2>
              <p className="mt-1 text-sm text-stone-600">Ask them to open their saved trip and select Share with support. They can give you a one-time code to open a read-only schedule.</p>
              {mayInvite ? <Link href="/admin/accounts/support" className="mt-3 inline-flex min-h-11 items-center rounded-md bg-[var(--navy)] px-4 text-sm font-semibold text-white">Open support code</Link> : <p className="mt-2 text-sm"><Link href="/login?next=%2Fadmin%2Faccounts" className="font-semibold underline">Sign in with the verified owner account</Link> to open a support code.</p>}
            </div>
            <div className="mb-6 flex flex-wrap gap-6 border border-[var(--gold-light)] bg-[var(--cream-deep)] p-5">
              <div><p className="font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">{accounts.length}</p><p className="text-[10px] font-bold uppercase tracking-[0.12em] text-stone-500">Total accounts</p></div>
              <div><p className="font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">{verified}</p><p className="text-[10px] font-bold uppercase tracking-[0.12em] text-stone-500">Email-verified</p></div>
              <div><p className="font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">{accounts.filter((a) => a.itineraryCount > 0).length}</p><p className="text-[10px] font-bold uppercase tracking-[0.12em] text-stone-500">With saved itineraries</p></div>
              <div><p className="text-3xl font-semibold text-[var(--navy)]">{accounts.reduce((n,a) => n + a.itineraryCount, 0)}</p><p className="text-xs text-stone-600">Saved itineraries</p></div>
              <div><p className="text-3xl font-semibold text-[var(--navy)]">{accounts.filter(a => a.plan === "pro").length}</p><p className="text-xs text-stone-600">Pro accounts</p></div>
            </div>

            {accounts.length === 0 ? (
              <div className="border border-dashed border-[var(--gold-light)] p-10 text-center">
                <p className="font-[family-name:var(--font-display)] text-2xl text-[var(--navy)]">No accounts yet.</p>
                <p className="mt-2 text-sm text-stone-600">Registered travelers will appear here.</p>
              </div>
            ) : (
              <><form className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="text-sm font-medium">Search customers<input name="q" defaultValue={query} placeholder="Name or email" className="mt-1 min-h-11 w-full rounded-md border bg-white px-3" /></label>
                <label className="text-sm font-medium">Plan<select name="plan" defaultValue={plan} className="mt-1 min-h-11 w-full rounded-md border bg-white px-3"><option value="">All plans</option><option value="free">{ADMIN_ACCOUNT_LABELS.free}</option><option value="pro">{ADMIN_ACCOUNT_LABELS.pro}</option><option value="legacy">Existing legacy plans</option></select></label>
                <label className="text-sm font-medium">Itineraries<select name="usage" defaultValue={usage} className="mt-1 min-h-11 w-full rounded-md border bg-white px-3"><option value="">Any count</option><option value="empty">None</option><option value="one">One</option><option value="full">At or above limit</option></select></label>
                <div className="flex items-end gap-2"><button className="min-h-11 rounded-md bg-[var(--navy)] px-4 text-sm font-semibold text-white">Apply</button><Link href="/admin/accounts" className="inline-flex min-h-11 items-center text-sm underline">Reset</Link></div>
              </form><p className="mb-3 text-sm text-stone-600">Showing {visible.length} of {accounts.length} customers · Two saved itineraries per account.</p><AdminAccountsTable accounts={visible} /></>

            )}
            <p className="mt-4 text-xs leading-5 text-stone-400">
              Customer details are private. Itinerary schedules require a customer-generated support code.
            </p>
            {requests.length > 0 && <PlanRequests requests={requests} now={now} />}
            {mayInvite && <details className="mt-8 rounded-xl border p-4"><summary className="cursor-pointer font-semibold">Account invitations</summary><div className="mt-4"><AccountInvitationsPanel /></div></details>}
          </>
        )}
      </section>
    </>
  );
}

