"use client";

import { Icon } from "@/components/icons/Icon";
import { useTripLang } from "@/components/companion/trip-lang";
import type { TripGroupMessage } from "@/lib/trip-group-store";
import { CHAT_COPY } from "@/lib/trip-page-copy";
import { callRowModel } from "@/lib/trip-chat-call-entry";
import { formatStamp } from "@/lib/trip-wallet-copy";

/**
 * A call in the trip chat history, centered like a day separator (the app's CallEntryRow, NAT-045). A call that
 * connected: a phone icon and its length (m:ss). Missed or declined: a red phone-off icon. No words on screen; the
 * spoken label says it in the trip page's language. The length stays left-to-right inside Hebrew. It is never drawn as
 * a message bubble, so it can never be mistaken for something a person wrote.
 */
export function TripChatCallRow({ message }: { message: TripGroupMessage }) {
  const lang = useTripLang();
  const ct = CHAT_COPY[lang];
  const row = callRowModel(message, ct);
  if (!row) return null;
  const stamp = formatStamp(message.at, lang);
  return <li data-testid="call-entry" data-outcome={row.outcome} className="self-center">
    <div role="img" aria-label={row.label + ", " + stamp} className={"inline-flex min-h-8 items-center gap-2 rounded-full border bg-white px-3.5 " + (row.connected ? "border-slate-200 text-[#15204A]" : "border-red-700 text-red-700")}>
      <Icon name={row.connected ? "phone" : "phone-off"} className="size-4 shrink-0" strokeWidth={2} />
      {row.connected ? <bdi dir="ltr" data-testid="call-entry-length" className="text-sm font-bold tabular-nums">{row.length}</bdi> : null}
      <time dateTime={message.at} className="text-xs text-slate-600"><bdi>{stamp}</bdi></time>
    </div>
  </li>;
}
