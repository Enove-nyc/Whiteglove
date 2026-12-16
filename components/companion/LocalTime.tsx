"use client";

import { useSyncExternalStore } from "react";
import type { CallLang } from "@/lib/trip-page-copy";
import { formatSync, formatSyncShort } from "@/lib/trip-wallet-copy";

const subscribe = () => () => {};

/**
 * A moment shown in the viewer's own time zone. The server cannot know that zone, so its first paint keeps the space
 * but shows nothing (hidden from the eye and from screen readers, no "UTC" label), and the browser fills in local
 * time as soon as it hydrates. `template` is a sentence with {time} in it. `short` drops the year and the zone name ("5:12 PM").
 */
export default function LocalTime({ iso, lang, template, short = false }: { iso: string; lang: CallLang; template?: string; short?: boolean }) {
  const local = useSyncExternalStore(subscribe, () => true, () => false);
  const text = local ? (short ? formatSyncShort(iso, lang, true) : formatSync(iso, lang, true)) : formatSyncShort(iso, lang, false); // before hydration: an invisible placeholder with no zone label
  const time = local
    ? <time dateTime={iso} dir="auto">{text}</time>
    : <time dateTime={iso} dir="auto" aria-hidden="true" data-first-paint="true" style={{ visibility: "hidden" }}>{text}</time>;
  if (!template) return time;
  const [before, after] = template.split("{time}");
  return <>{before}{time}{after}</>;
}
