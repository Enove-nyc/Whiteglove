"use client";

import { useEffect } from "react";

/** Sets <html lang> and dir for a Spanish or Hebrew view. English leaves the document as it is. */
export default function DocumentLang({ lang }: { lang: "en" | "es" | "he"; dir?: "rtl" | "ltr" }) {
  useEffect(() => {
    const root = document.documentElement;
    const previousLang = root.lang;
    const previousDir = root.getAttribute("dir");
    root.lang = lang;
    if (lang === "he") root.setAttribute("dir", "rtl");
    else root.setAttribute("dir", "ltr");
    return () => {
      root.lang = previousLang || "en";
      if (previousDir) root.setAttribute("dir", previousDir);
      else root.removeAttribute("dir");
    };
  }, [lang]);
  return null;
}
