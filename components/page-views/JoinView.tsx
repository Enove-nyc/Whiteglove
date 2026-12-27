import AppUtilityHeader from "@/components/companion/AppUtilityHeader";
import JoinEntry from "@/components/identity/JoinEntry";
import ScanInviteQr from "@/components/ScanInviteQr";
import { BRAND_NAME, type SiteBrand } from "@/lib/site-brand-core";
import { pageMetadata } from "@/lib/seo";

export function joinMetadata(brand: SiteBrand) {
  const name = BRAND_NAME[brand];
  return { ...pageMetadata({ title: `Your invitation — ${name}`, description: "Accept your invitation to create an account.", path: "/join", noIndex: true }), referrer: "no-referrer" as const };
}

export default function JoinView({ siteBrand, codesOn }: { siteBrand: SiteBrand; codesOn: boolean }) {
  const name = BRAND_NAME[siteBrand];
  return <main className="min-h-dvh bg-[#f5f6f9]">
    <AppUtilityHeader title={name} />
    <section className="mx-auto max-w-lg px-5 py-6 sm:px-8">
      <div className="rounded-xl border border-[var(--gold-light)] bg-white p-6 sm:p-9">
        <p className="text-xs font-semibold uppercase tracking-wide text-[var(--gold-ink)]">{name}</p>
        <h1 className="mt-3 text-2xl font-bold text-[var(--navy)]">Your invitation</h1>
        <JoinEntry codesOn={codesOn} />
        <ScanInviteQr />
      </div>
    </section>

  </main>;
}
