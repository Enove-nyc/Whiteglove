"use client";

import { useEffect, useState } from "react";

export default function AddToGoogleWallet({
  shareId,
  itemId,
  type,
  locale,
}: {
  shareId: string;
  itemId: string;
  type: "flight" | "lodging" | "activity";
  locale: "en" | "es" | "he";
}) {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch("/api/wallet/google?status=1", { credentials: "same-origin", cache: "no-store" })
      .then((res) => { if (alive) setAvailable(res.ok); })
      .catch(() => { if (alive) setAvailable(false); });
    return () => { alive = false; };
  }, []);
  if (!available) return null;
  const badge = locale === "he" ? "/wallet/add-to-google-wallet-he.svg" : locale === "es" ? "/wallet/add-to-google-wallet-es.svg" : "/wallet/add-to-google-wallet-en.svg";
  const label = locale === "es" ? "Añadir a Google Wallet" : "Add to Google Wallet";
  const copy = {
    hebrew: "הוספה ל-Google Wallet",
  };
  const alt = locale === "he" ? copy.hebrew : label;
  return (
    <button
      type="button"
      className="mt-2 inline-flex border-0 bg-transparent p-0"
      lang={locale}
      dir={locale === "he" ? "rtl" : "ltr"}
      aria-label={alt}
      onClick={() => {
        const kind = location.pathname.startsWith("/i/") ? "i" : "t";
        const query = new URLSearchParams({ share: shareId, item: itemId, type, kind, lang: locale });
        fetch("/api/wallet/google?" + query.toString(), { credentials: "same-origin", cache: "no-store" })
          .then((res) => res.ok ? res.json() : null)
          .then((data: { saveUrl?: string } | null) => {
            if (data?.saveUrl) window.open(data.saveUrl, "_blank", "noopener");
          })
          .catch(() => {});
      }}
    >
      <img src={badge} alt={alt} lang={locale} dir={locale === "he" ? "rtl" : "ltr"} height={48} style={{ height: 48, width: "auto" }} />
    </button>
  );
}
