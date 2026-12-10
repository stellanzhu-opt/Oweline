"use client";

import { useEffect, useState } from "react";
import { recordDemoViewed } from "./actions";

const cases = [
  { reference: "DEMO-104", name: "Northwind Studio", amount: "USD 480.00",
    state: ["Needs attention", "需要处理"], diagnosis: ["Payment requires authentication.", "付款需要客户认证。"],
    activity: ["A payment attempt requires customer action.", "一次付款尝试需要客户操作。"] },
  { reference: "DEMO-118", name: "Cedar Office", amount: "EUR 780.00",
    state: ["Promise recorded", "已记录付款承诺"], diagnosis: ["Wait until the promised date.", "等待承诺付款日期。"],
    activity: ["A payment promise is on file.", "已有付款承诺记录。"] },
  { reference: "DEMO-131", name: "Harbor Design", amount: "GBP 320.00",
    state: ["Disputed / On hold", "争议 / 已暂停"], diagnosis: ["Pause follow-up and review the dispute.", "暂停跟进并核查争议。"],
    activity: ["Stripe reported an open dispute.", "Stripe 已报告一笔未关闭的争议。"] },
] as const;

export function ReceivablesDemo({ zh }: { zh: boolean }) {
  const [index, select] = useState(0);
  const [promiseKept, setPromiseKept] = useState(false);
  const [customerDisputeResolved, setCustomerDisputeResolved] = useState(false);
  const language = zh ? 1 : 0;
  const selected = cases[index];
  useEffect(() => {
    if (sessionStorage.getItem("receivables-demo-viewed")) return;
    sessionStorage.setItem("receivables-demo-viewed", "1");
    void recordDemoViewed().catch(() => {});
  }, []);
  return (
    <div className="grid gap-5 md:grid-cols-2">
      <section aria-label={zh ? "样例队列" : "Sample queue"} className="space-y-2">
        {cases.map((item, itemIndex) => <button type="button" key={item.reference}
          aria-pressed={itemIndex === index}
          className="block w-full rounded-lg border border-border bg-card p-4 text-left aria-pressed:border-primary"
          onClick={() => select(itemIndex)}>
          <span className="block font-semibold">{item.name} · {item.reference}</span>
          <span className="block text-sm text-muted-foreground">{item.amount} · {item.state[language]}</span>
        </button>)}
      </section>
      <section className="space-y-3 rounded-lg border border-border bg-card p-5" aria-live="polite">
        <h2 className="text-xl font-semibold">{selected.reference}</h2>
        <p>{selected.amount}</p>
        <p>{selected.diagnosis[language]}</p>
        <p className="text-sm text-muted-foreground">{selected.activity[language]}</p>
        {index === 1 && <div className="space-y-2">
          <button type="button" disabled={promiseKept} className="rounded border px-3 py-2"
            onClick={() => setPromiseKept(true)}>{zh ? "演示确认 Stripe 付款" : "Simulate confirmed Stripe payment"}</button>
          {promiseKept && <p>{zh ? "时间线 · 已确认付款，承诺已履行" : "Timeline · Payment confirmed, promise kept"}</p>}
        </div>}
        {index === 2 && <div className="space-y-2">
          <p>{zh ? "客户发票争议 · PO 不正确" : "Customer invoice dispute · Incorrect PO"}</p>
          <button type="button" disabled={customerDisputeResolved} className="rounded border px-3 py-2"
            onClick={() => setCustomerDisputeResolved(true)}>{zh ? "演示解决客户争议" : "Resolve sample customer dispute"}</button>
          {customerDisputeResolved && <p>{zh ? "时间线 · 客户争议已解决，Stripe 争议仍开放，催收继续暂停" : "Timeline · Customer dispute resolved. The open Stripe dispute still pauses reminders."}</p>}
        </div>}
      </section>
    </div>
  );
}
