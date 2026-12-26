"use client";

import { useMemo } from "react";
import { qrSvg } from "@/lib/qr-svg";

/** Shows a QR code for a trip invite or share link. */
export default function InviteQr({ url, label = "Invite QR code" }: { url: string; label?: string }) {
  const svg = useMemo(() => (url ? qrSvg(url) : null), [url]);
  if (!svg) return null;
  return (
    <figure className="mt-3 inline-block">
      <img src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)} alt={label} width={168} height={168} className="h-40 w-40 bg-white" />
      <figcaption className="mt-1 text-xs text-stone-500">Scan to open this invite</figcaption>
    </figure>
  );
}
