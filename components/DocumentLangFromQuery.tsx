"use client";

import { useEffect, useState } from "react";
import DocumentLang from "@/components/DocumentLang";
import { pageLang, type PageLang } from "@/lib/page-lang";

/** Reads ?lang=es or ?lang=he in the browser and sets the document language. */
export default function DocumentLangFromQuery() {
  const [lang, setLang] = useState<PageLang>("en");
  useEffect(() => {
    setLang(pageLang(new URLSearchParams(window.location.search).get("lang")));
  }, []);
  return <DocumentLang lang={lang} dir={lang === "he" ? "rtl" : "ltr"} />;
}
