"use client";

import { useMemo, useState } from "react";
import { Icon } from "@/components/icons/Icon";

export type PinStop = {
  itemId: string;
  day: number;
  title: string;
  time: string | null;
  dow: string;
  kind: "activity" | "lodging" | "flight";
};

export type PinnedItemRef = {
  itemId: string;
  day: number;
  title: string;
  time: string | null;
};

const COPY = {
  en: { pin: "Pin a stop", search: "Search stops", remove: "Remove stop", open: "Open stop" },
  es: { pin: "Fijar una parada", search: "Buscar paradas", remove: "Quitar parada", open: "Abrir parada" },
  he: { pin: "הצמדת עצירה", search: "חיפוש עצירות", remove: "הסרת עצירה", open: "פתיחת עצירה", "lang=": "he" },
} as const;

function displayTime(time: string | null): string {
  if (!time) return "";
  return time.replace(/^0/, "");
}

export function pinLabel(ref: PinnedItemRef, dow: string): string {
  const when = [dow, displayTime(ref.time)].filter(Boolean).join(" ");
  return when ? ref.title + " · " + when : ref.title;
}

export function ChatPinButton({
  lang,
  dir,
  disabled,
  onClick,
}: {
  lang: "en" | "es" | "he";
  dir?: "rtl" | "ltr";
  disabled?: boolean;
  onClick: () => void;
}) {
  const copy = COPY[lang];
  return (
    <button
      type="button"
      lang={lang} dir={dir ?? (lang === "he" ? "rtl" : "ltr")}
      onClick={onClick}
      disabled={disabled}
      title={copy.pin}
      aria-label={copy.pin}
      data-testid="chat-pin-stop"
      style={{ flex: "none", border: 0, background: "none", color: "#1F2E5C", cursor: disabled ? "default" : "pointer", width: 38, height: 42, borderRadius: 12, padding: 0, display: "flex", alignItems: "center", justifyContent: "center", opacity: disabled ? 0.45 : 1 }}
    >
      <Icon name="pin" className="h-[20px] w-[20px]" />
    </button>
  );
}

export function ChatPinPicker({
  lang,
  dir,
  stops,
  onPick,
  onClose,
}: {
  lang: "en" | "es" | "he";
  dir?: "rtl" | "ltr";
  stops: PinStop[];
  onPick: (stop: PinStop) => void;
  onClose: () => void;
}) {
  const copy = COPY[lang];
  const [query, setQuery] = useState("");
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<number, PinStop[]>();
    for (const stop of stops) {
      if (q && !stop.title.toLowerCase().includes(q)) continue;
      const list = map.get(stop.day) ?? [];
      list.push(stop);
      map.set(stop.day, list);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [query, stops]);

  return (
    <div
      data-testid="chat-pin-picker"
      lang={lang} dir={dir ?? (lang === "he" ? "rtl" : "ltr")}
      style={{ marginBottom: 8, border: "1px solid rgba(21,32,74,.12)", borderRadius: 12, background: "#fff", maxHeight: 220, overflow: "auto", padding: 8 }}
    >
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={copy.search}
          aria-label={copy.search}
          style={{ flex: 1, minWidth: 0, minHeight: 36, border: "1px solid rgba(21,32,74,.12)", borderRadius: 8, padding: "6px 8px", fontSize: 14 }}
        />
        <button type="button" onClick={onClose} aria-label={copy.remove} title={copy.remove} style={{ border: 0, background: "none", cursor: "pointer", width: 36, height: 36 }}>
          <Icon name="close" className="h-4 w-4" />
        </button>
      </div>
      {groups.map(([day, rows]) => (
        <div key={day} style={{ marginTop: 6 }}>
          <p style={{ margin: "4px 2px", fontSize: 11, fontWeight: 700, color: "#8a6a2f" }}>{rows[0]?.dow || ("Day " + day)}</p>
          {rows.map((stop) => (
            <button
              key={stop.itemId + "-" + stop.day}
              type="button"
              onClick={() => onPick(stop)}
              style={{ display: "flex", width: "100%", alignItems: "center", gap: 8, border: 0, background: "none", cursor: "pointer", textAlign: "start", padding: "8px 4px", fontSize: 13, color: "#1F2E5C" }}
            >
              <Icon name={stop.kind === "flight" ? "plane" : stop.kind === "lodging" ? "bed" : "pin"} className="h-4 w-4" />
              <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{pinLabel(stop, "")}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

export function ChatPinTag({
  lang,
  dir,
  itemRef,
  dow,
  removable,
  missing,
  onRemove,
  onOpen,
}: {
  lang: "en" | "es" | "he";
  dir?: "rtl" | "ltr";
  itemRef: PinnedItemRef;
  dow: string;
  removable?: boolean;
  missing?: boolean;
  onRemove?: () => void;
  onOpen?: () => void;
}) {
  const copy = COPY[lang];
  const label = pinLabel(itemRef, dow);
  return (
    <div
      data-testid="chat-pin-tag"
      lang={lang} dir={dir ?? (lang === "he" ? "rtl" : "ltr")}
      style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6, padding: "4px 8px", borderRadius: 999, background: "#FAF8F3", color: "#1F2E5C", fontSize: 12, fontWeight: 600, maxWidth: "100%" }}
    >
      <button
        type="button"
        onClick={missing ? undefined : onOpen}
        disabled={missing || !onOpen}
        aria-label={copy.open}
        title={label}
        style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, border: 0, background: "none", cursor: missing || !onOpen ? "default" : "pointer", color: "inherit", font: "inherit", padding: 0 }}
      >
        <Icon name="pin" className="h-3.5 w-3.5" />
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
      </button>
      {removable && (
        <button type="button" onClick={onRemove} aria-label={copy.remove} title={copy.remove} style={{ border: 0, background: "none", cursor: "pointer", color: "inherit", display: "flex", padding: 0 }}>
          <Icon name="close" className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
