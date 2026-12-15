"use client";

import { useSyncExternalStore } from "react";
import type { CallLang } from "@/lib/trip-page-copy";
import { formatSync, formatSyncShort } from "@/lib/trip-wallet-copy";

const subscribe = () => () => {};

/**
 * A moment shown in the viewer's own time zone. The server and the first paint use UTC (with the zone named), then the
 * browser switches to local time, so the page never shows a mismatch. `template` is a sentence with {time} in it. `short` drops the year and the zone name ("5:12 PM").
 */
export default function LocalTime({ iso, lang, template, short = false }: { iso: string; lang: CallLang; template?: string; short?: boolean }) {
  const local = useSyncExternalStore(subscribe, () => true, () => false);
  const time = <time dateTime={iso} dir="auto">{short ? formatSyncShort(iso, lang, local) : formatSync(iso, lang, local)}</time>;
  if (!template) return time;
  const [before, after] = template.split("{time}");
  return <>{before}{time}{after}</>;
}
