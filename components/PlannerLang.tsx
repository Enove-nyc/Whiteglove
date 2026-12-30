"use client";

import { useEffect } from "react";
import { localizePlannerPhrase, type PlannerUiLang } from "@/lib/planner-i18n";

function translateTree(root: ParentNode, lang: PlannerUiLang) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const node of nodes) {
    const raw = node.nodeValue ?? "";
    if (!raw.trim()) continue;
    const next = localizePlannerPhrase(raw, lang);
    if (next !== raw) node.nodeValue = next;
  }
  for (const el of Array.from(root.querySelectorAll("[placeholder],[aria-label],[title]"))) {
    for (const attr of ["placeholder", "aria-label", "title"]) {
      const value = el.getAttribute(attr);
      if (!value) continue;
      const next = localizePlannerPhrase(value, lang);
      if (next !== value) el.setAttribute(attr, next);
    }
  }
}

/** Translate planner chrome for ?lang=es and ?lang=he without changing stored trip text that is not a known label. */
export default function PlannerLang({ lang }: { lang: PlannerUiLang }) {
  useEffect(() => {
    if (lang === "en") return;
    const root = document.querySelector(".itinerary-planner") ?? document.body;
    let raf = 0;
    const run = () => {
      raf = 0;
      translateTree(root, lang);
    };
    const schedule = () => {
      if (!raf) raf = window.requestAnimationFrame(run);
    };
    run();
    const observer = new MutationObserver(schedule);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [lang]);
  return null;
}
