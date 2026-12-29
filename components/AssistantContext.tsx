"use client";

import { useState } from "react";

/** Shows the route, dates, or day handed to Ask AI, and lets the visitor remove it before asking. */
export default function AssistantContext({ context }: { context: string }) {
  const [shown, setShown] = useState(context);
  if (!shown) return null;
  return (
    <div className="mb-4 rounded-xl border border-[var(--gold-light)] bg-white p-4" data-testid="assistant-context">
      <p className="text-sm font-semibold text-[var(--navy)]">Details Ask AI will use</p>
      <p className="mt-1 text-sm text-stone-700">{shown}</p>
      <p className="mt-1 text-xs text-stone-600">Private documents and messages are not included. Review any suggestion before adding it to a trip.</p>
      <div className="mt-2 flex flex-wrap gap-3">
        <button
          type="button"
          className="min-h-11 rounded-lg bg-[#15204A] px-3 text-sm font-semibold text-white"
          onClick={() => {
            const box = document.querySelector<HTMLTextAreaElement | HTMLInputElement>("[data-ai-assistant] textarea, [data-ai-assistant] input[type='text']");
            if (!box) return;
            const prefix = box.value.trim();
            const next = prefix ? `${prefix}\n${shown}` : shown;
            const proto = box instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
            setter?.call(box, next);
            box.dispatchEvent(new Event("input", { bubbles: true }));
            box.focus();
          }}
        >
          Use these details
        </button>
        <button type="button" className="min-h-11 text-sm font-semibold underline" onClick={() => setShown("")}>Remove</button>
      </div>
    </div>
  );
}
