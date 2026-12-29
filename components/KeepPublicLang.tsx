"use client";

import { useEffect } from "react";
import { keptLang, withKeptLang } from "@/lib/keep-trip-lang";
import { PUBLIC_LANG_COPY, translateDynamicPublicText } from "@/lib/public-lang-copy";

/**
 * Keeps ?lang=es or ?lang=he when a visitor moves between public pages.
 *
 * The public pages are English, but ?lang=es or ?lang=he on the address makes parts of them
 * (the Google Play badge, the "Found a problem?" link, the trip pages) show that language.
 * Their links are written without a language, so following one dropped it.
 *
 * This runs only in the browser, after the page loads, and only when the address asks for
 * es or he. English pages, and the prerendered static copies, are left exactly as built:
 * nothing is rendered and no link is changed. Each same-site link gets the language added to
 * its address, so a plain click, a new tab and a copied link all keep it.
 */

function translatePublicTree(root: ParentNode, dict: Record<string, string>, lang: "es" | "he") {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const node of nodes) {
    const raw = node.nodeValue ?? "";
    const trimmed = raw.trim();
    if (node.parentElement?.closest('script,style,noscript')) continue;
    if (node.parentElement?.closest('[translate="no"], [data-no-localize]')) continue;
    const hit = dict[trimmed] ?? dict[trimmed.replace(/\s+/g, " ")] ?? translateDynamicPublicText(trimmed, lang) ?? undefined;
    if (hit && hit !== trimmed) node.nodeValue = raw.replace(trimmed, hit);
  }
  if (lang === "he") {
    for (const node of nodes) {
      const text = (node.nodeValue ?? "").trim();
      if (!text || /[\u0590-\u05FF]/.test(text) || !/[A-Za-z0-9@.]/.test(text)) continue;
      const parent = node.parentElement;
      if (!parent || parent.closest("script,style,noscript")) continue;
      if (parent.closest('[translate="no"], [data-no-localize]')) continue;
      if (parent.closest("bdi")) continue;
      if (parent.childNodes.length === 1 && parent.getAttribute("dir") === "auto") continue;
      const bdi = document.createElement("bdi");
      parent.insertBefore(bdi, node);
      bdi.appendChild(node);
    }
  }
  for (const el of Array.from(root.querySelectorAll("input, textarea"))) {
    if (!(el instanceof HTMLInputElement) && !(el instanceof HTMLTextAreaElement)) continue;
    const current = el.value;
    const translated = current && (dict[current] ?? dict[current.replace(/\s+/g, " ")]);
    if (translated && translated !== current) {
      el.value = translated;
      el.dataset.wgLangValue = "1";
    }
  }
  for (const el of Array.from(root.querySelectorAll("[placeholder],[aria-label],[title]"))) {
    if (el.closest('[translate="no"], [data-no-localize]')) continue;
    for (const attr of ["placeholder", "aria-label", "title"]) {
      const value = el.getAttribute(attr);
      if (value && dict[value] && dict[value] !== value) el.setAttribute(attr, dict[value]);
    }
  }
}

function keepLangOnLinks(lang: "es" | "he") {
  const fix = (a: HTMLAnchorElement) => {
    const raw = a.getAttribute("href");
    if (!raw || raw.startsWith("#") || a.hasAttribute("download")) return;
    let url: URL;
    try { url = new URL(raw, window.location.href); } catch { return; }
    if (url.origin !== window.location.origin) return;
    if (/^\/(api|_next|static-variant)(\/|$)/.test(url.pathname)) return;
    if (/\.[a-z0-9]{2,5}$/i.test(url.pathname)) return;
    if (url.searchParams.has("lang")) return;
    const path = url.pathname + url.search + url.hash;
    const kept = withKeptLang(path, lang);
    if (kept === path) return;
    a.setAttribute("href", /^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith("//") ? url.origin + kept : kept);
  };
  const scan = (root: ParentNode) => root.querySelectorAll<HTMLAnchorElement>("a[href]").forEach(fix);
  scan(document);
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "attributes" && record.target instanceof HTMLAnchorElement) fix(record.target);
      record.addedNodes.forEach((node) => {
        if (node instanceof HTMLAnchorElement) fix(node);
        else if (node instanceof Element) scan(node);
      });
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["href"] });
  // Next's <Link> moves to the address it was given in code, not the one in the page, so a plain
  // left click on a same-site link that lost the language opens the address that keeps it.
  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const a = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!(a instanceof HTMLAnchorElement) || (a.target && a.target !== "_self")) return;
    fix(a);
    let url: URL;
    try { url = new URL(a.getAttribute("href") ?? "", window.location.href); } catch { return; }
    if (url.origin !== window.location.origin || keptLang(url.searchParams.get("lang")) !== lang) return;
    if (url.pathname === window.location.pathname && url.search === window.location.search) return;
    event.preventDefault();
    window.location.assign(url.href);
  };
  document.addEventListener("click", onClick, true);
  return () => { observer.disconnect(); document.removeEventListener("click", onClick, true); };
}

export default function KeepPublicLang() {
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get("lang");
    let lang = keptLang(asked);
    if (!lang && asked !== "en") {
      try { lang = keptLang(localStorage.getItem("wg-lang")); } catch { /* storage blocked */ }
      if (!lang) {
        const cookie = document.cookie.match(/(?:^|; )wg-lang=(es|he)(?:;|$)/);
        lang = keptLang(cookie?.[1]);
      }
    }
    if (!lang) return;
    if (lang === "he") {
      document.documentElement.lang = "he";
      document.documentElement.dir = "rtl";
    } else {
      document.documentElement.lang = lang;
      document.documentElement.dir = "ltr";
    }
    const dict = PUBLIC_LANG_COPY[lang];
    const run = () => translatePublicTree(document.body, dict, lang);
    run();
    const translator = new MutationObserver(run);
    translator.observe(document.body, { childList: true, subtree: true, characterData: true });
    const stopLinks = keepLangOnLinks(lang);
    return () => { translator.disconnect(); stopLinks?.(); };
  }, []);
  return null;
}
