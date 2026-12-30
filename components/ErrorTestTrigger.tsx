"use client";

import type { ReactElement } from "react";
import type { UiLang } from "@/lib/ui-i18n";

export default function ErrorTestTrigger({ lang, dir }: { lang: UiLang; dir: "ltr" | "rtl" }): ReactElement | null {
  if (typeof document !== "undefined") {
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
  }
  throw new Error("Preview error-page test (" + lang + ")");
}
