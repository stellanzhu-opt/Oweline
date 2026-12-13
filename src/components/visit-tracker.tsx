"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { classifyReferrer } from "@/lib/analytics/referrer";

const VISITOR_KEY = "cr_visitor_id";
const SESSION_KEY = "cr_visit_session";
const SESSION_TS_KEY = "cr_visit_session_ts";
const SESSION_WINDOW_MS = 30 * 60_000;

/** Fire-and-forget visit beacon. One row per pageview; visits dedupe by a 30-min rolling window. */
export function VisitTracker() {
  const pathname = usePathname();

  useEffect(() => {
    if (!pathname) return;
    if (/^\/(?:admin|api|dashboard|login|forgot-password|reset-password)(?:\/|$)/.test(pathname)) return;
    if (pathname.startsWith("/signup/") || (pathname.startsWith("/audit/report/") && pathname !== "/audit/report/demo")) return;

    let visitorId = localStorage.getItem(VISITOR_KEY);
    if (!visitorId) {
      visitorId = crypto.randomUUID();
      localStorage.setItem(VISITOR_KEY, visitorId);
    }
    const now = Date.now();
    const lastTs = Number(localStorage.getItem(SESSION_TS_KEY) ?? "0");
    let visitSessionId = localStorage.getItem(SESSION_KEY);
    if (!visitSessionId || now - lastTs > SESSION_WINDOW_MS) {
      visitSessionId = crypto.randomUUID();
    }
    localStorage.setItem(SESSION_KEY, visitSessionId);
    localStorage.setItem(SESSION_TS_KEY, String(now));

    const { domain, referrerClass: cls } = classifyReferrer(document.referrer);
    fetch("/api/track/visit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path: pathname.slice(0, 300),
        visitorId,
        visitSessionId,
        referrerDomain: domain,
        referrerClass: cls,
      }),
      keepalive: true,
    }).catch(() => {});
  }, [pathname]);

  return null;
}
