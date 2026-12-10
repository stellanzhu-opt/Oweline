"use client";

import { useEffect, useRef } from "react";
import { trackCaseVisit } from "./actions";

export function CaseTelemetry({ invoiceId }: { invoiceId?: string }) {
  const previous = useRef<string | null>(null);
  useEffect(() => {
    const key = invoiceId ?? "queue";
    if (previous.current === key) return;
    previous.current = key;
    void trackCaseVisit(invoiceId).catch(() => {});
  }, [invoiceId]);
  return null;
}
