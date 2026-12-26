"use client";

import { useId, useState } from "react";
import { Icon } from "@/components/icons/Icon";
import LocalTime from "@/components/companion/LocalTime";
import type { CallLang } from "@/lib/trip-page-copy";

/**
 * The wallet's Offline readiness card: one short line, and the longer advice behind an info button. A hover tooltip alone
 * is invisible on a touch screen, so the button opens the same words in the card (tap again to close). The tooltip stays
 * for a mouse. The button is a 44px target that sits in the heading row without making it taller.
 */
export default function OfflineReadinessCard({ lang, heading, infoLabel, advice, countsText, syncedAt, syncedTemplate, noSyncText, onSaveAll, saveAllLabel = "Save all for offline" }: {
  lang: CallLang; heading: string; infoLabel: string; advice: string; countsText: string; syncedAt: string | null | undefined; syncedTemplate: string; noSyncText: string;
  onSaveAll?: () => Promise<void> | void; saveAllLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return <section data-testid="wallet-readiness" title={advice} className="rounded-3xl border border-slate-200 bg-white p-4">
    <div className="flex items-center justify-between gap-2">
      <h3 className="font-bold">{heading}</h3>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls={panelId} aria-label={infoLabel} title={infoLabel} data-testid="wallet-readiness-info" className="-my-2 -me-2 inline-grid size-11 shrink-0 place-items-center rounded-full text-[#15204A] [-webkit-tap-highlight-color:transparent] hover:bg-slate-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#15204A]">
        <Icon name="info" className="size-5" strokeWidth={open ? 2.2 : 1.7} />
      </button>
    </div>
    <p dir="auto" className="mt-1 text-sm text-slate-600"><span className="font-semibold text-[#15204A]">{countsText}</span>{" · "}{syncedAt ? <LocalTime iso={syncedAt} lang={lang} template={syncedTemplate} short /> : noSyncText}</p>
    {onSaveAll && <button type="button" onClick={() => void onSaveAll()} className="mt-3 min-h-11 rounded-xl bg-[#15204A] px-4 text-sm font-semibold text-white">{saveAllLabel}</button>}
    <p id={panelId} hidden={!open} dir="auto" data-testid="wallet-readiness-advice" className="mt-2 rounded-2xl bg-[#F7F4EE] p-3 text-sm text-slate-700">{advice}</p>
  </section>;
}
