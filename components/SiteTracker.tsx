"use client";

import { useEffect } from "react";
import { usePublicPathname as usePathname } from "@/lib/use-public-pathname";
import { isGrowthPublicPath, trafficSource, type GrowthEvent } from "@/lib/growth-events";

function track(event: GrowthEvent) {
  void fetch("/api/analytics", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "growth_event", value: event }), keepalive: true }).catch(() => undefined);
}

export default function SiteTracker() {
  const pathname = usePathname();
  useEffect(() => {
    if (!isGrowthPublicPath(pathname)) return;
    const seenKey = `white-glove-viewed:${pathname}`;
    try {
      if (!sessionStorage.getItem("white-glove-growth-session")) {
        sessionStorage.setItem("white-glove-growth-session", "1");
        track("session");
        track(trafficSource(document.referrer, window.location.origin, new URLSearchParams(window.location.search).get("ref") === "share"));
        try {
          if (localStorage.getItem("white-glove-returning")) track("returning_session");
          localStorage.setItem("white-glove-returning", "1");
        } catch { /* no returning-session measurement when storage is unavailable */ }
      }
      if (sessionStorage.getItem(seenKey)) return;
      sessionStorage.setItem(seenKey, "1");
    } catch { /* browsing works without storage */ }
    void fetch("/api/analytics", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "page_view", value: pathname }), keepalive: true }).catch(() => undefined);
  }, [pathname]);
  useEffect(() => {
    const installed = () => track("app_install");
    window.addEventListener("appinstalled", installed);
    return () => window.removeEventListener("appinstalled", installed);
  }, []);
  return null;
}
