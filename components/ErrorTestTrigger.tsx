"use client";

import { useEffect, useState, type ReactElement } from "react";
import type { UiLang } from "@/lib/ui-i18n";

export default function ErrorTestTrigger({ lang, dir }: { lang: UiLang; dir: "ltr" | "rtl" }): ReactElement | null {
  const [boom, setBoom] = useState(false);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
    setBoom(true);
  }, [lang, dir]);
  if (boom) {
    throw new Error("Preview error-page test (" + lang + ")");
  }
  return null;
}
