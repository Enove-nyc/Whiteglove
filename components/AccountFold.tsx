import type { ReactNode } from "react";

/** Collapsible group on /account. Closed by default so the page stays short. Settings inside are unchanged. */
export default function AccountFold({ id, title, icon, children }: { id: string; title: string; icon: string; children: ReactNode }) {
  return (
    <details id={id} className="mt-4 rounded-2xl border border-[var(--gold-light)] bg-white px-4 py-1">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 text-start font-[family-name:var(--font-display)] text-2xl text-[var(--navy)]">
        <span aria-hidden="true" className="text-xl">{icon}</span>
        <span className="flex-1">{title}</span>
        <span aria-hidden="true" className="text-base text-[var(--gold-ink)]">▾</span>
      </summary>
      <div className="pb-4">{children}</div>
    </details>
  );
}
