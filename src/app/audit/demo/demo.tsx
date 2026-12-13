"use client";

import { useEffect, useState } from "react";
import { recordPublicExperience } from "./actions";

const cases = [
  { reference: "DEMO-104", name: "Northwind Studio", amount: "USD 480.00",
    state: ["Needs attention", "需要处理"], diagnosis: ["Payment requires authentication.", "付款需要客户认证。"],
    activity: ["Stripe reported customer action required.", "Stripe 报告需要客户完成操作。"],
    next: ["Review the Stripe-hosted payment route.", "核查 Stripe 托管付款入口。"] },
  { reference: "DEMO-118", name: "Cedar Office", amount: "EUR 780.00",
    state: ["Promise recorded", "已记录付款承诺"], diagnosis: ["Wait until the promised date.", "等待承诺付款日期。"],
    activity: ["A payment promise is on file. The invoice still has a balance.", "已有付款承诺，发票仍有待付余额。"],
    next: ["Follow up after the promised date if a balance remains.", "承诺日期后仍有余额时再跟进。"] },
  { reference: "DEMO-131", name: "Harbor Design", amount: "GBP 320.00",
    state: ["Disputed / On hold", "争议 / 已暂停"], diagnosis: ["Pause follow-up and review the dispute.", "暂停跟进并核查争议。"],
    activity: ["Stripe reported an open dispute.", "Stripe 已报告一笔未关闭的争议。"],
    next: ["Keep reminders paused while the Stripe dispute is open.", "Stripe 争议关闭前继续暂停客户跟进。"] },
  { reference: "DEMO-152", name: "Juniper Systems", amount: "USD 260.00",
    state: ["External payment reported", "已报告外部付款"], diagnosis: ["A bank transfer needs verification.", "有一笔银行转账待核实。"],
    activity: ["The reported transfer is separate from the Stripe invoice status.", "已报告的转账与 Stripe 发票状态分别记录。"],
    next: ["Compare the transfer reference and amount against the invoice.", "核对转账参考编号和发票金额。"] },
] as const;

function trackDemo() {
  try {
    if (sessionStorage.getItem("receivables-demo-viewed")) return;
    sessionStorage.setItem("receivables-demo-viewed", "1");
  } catch {
    // A disabled storage preference should not prevent the preview from working.
  }
  void recordPublicExperience("demo_viewed").catch(() => {});
}

export function ReceivablesDemo({ zh, embedded = false }: { zh: boolean; embedded?: boolean }) {
  const [index, select] = useState(0);
  const [promiseKept, setPromiseKept] = useState(false);
  const [customerDisputeResolved, setCustomerDisputeResolved] = useState(false);
  const [transferVerified, setTransferVerified] = useState(false);
  const language = zh ? 1 : 0;
  const selected = cases[index];
  useEffect(() => { if (!embedded) trackDemo(); }, [embedded]);
  const paid = index === 1 && promiseKept;
  const DetailHeading = embedded ? "h3" : "h2";
  const selectCase = (itemIndex: number) => {
    if (itemIndex === index) return;
    select(itemIndex);
    if (embedded) trackDemo();
    void recordPublicExperience("product_demo_scenario_changed").catch(() => {});
  };
  return (
    <div className="grid min-w-0 divide-y divide-border md:grid-cols-[.95fr_1.05fr] md:divide-x md:divide-y-0">
      <section aria-label={zh ? "样例队列" : "Sample queue"} className="min-w-0">
        <p className="border-b border-border px-4 py-2.5 text-xs font-semibold text-muted-foreground">{zh ? "行动队列" : "Action queue"}</p>
        {cases.map((item, itemIndex) => <button type="button" key={item.reference}
          aria-pressed={itemIndex === index}
          className="block min-h-14 w-full border-b border-border border-l-2 border-l-transparent px-4 py-2.5 text-left last:border-b-0 hover:bg-muted/65 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-pressed:border-l-primary aria-pressed:bg-accent"
          onClick={() => selectCase(itemIndex)}>
          <span className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
            <span className="text-sm font-semibold">{item.name}</span>
            <span className="text-xs font-semibold tabular-nums">{itemIndex === 1 && promiseKept ? "EUR 0.00" : item.amount}</span>
          </span>
          <span className="block text-xs text-muted-foreground">{itemIndex === 1 && promiseKept ? (zh ? "付款已确认" : "Payment confirmed") : item.state[language]}</span>
        </button>)}
      </section>
      <section className="min-w-0 space-y-3 px-4 py-4 sm:px-5" aria-live="polite">
        <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <p className="text-xs font-semibold tabular-nums text-muted-foreground">{selected.reference}</p>
          <span className="text-xs font-semibold tabular-nums">{zh ? "待付" : "Balance"} {paid ? "EUR 0.00" : selected.amount}</span>
        </header>
        <DetailHeading className="text-lg font-semibold leading-snug">{paid ? (zh ? "Stripe 已确认付款" : "Stripe confirmed payment") : selected.diagnosis[language]}</DetailHeading>
        <p className="text-sm leading-6 text-muted-foreground">{paid ? (zh ? "承诺已履行，发票已结清。" : "The promise was kept and the invoice balance is zero.") : selected.activity[language]}</p>
        {!paid && <div className="border-t border-border pt-3">
          <p className="text-xs font-semibold text-primary">{zh ? "下一步" : "Next action"}</p>
          <p className="mt-1 text-sm leading-5">{selected.next[language]}</p>
        </div>}
        {index === 1 && <div className="space-y-2">
          <button type="button" disabled={promiseKept} className="min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold hover:bg-muted disabled:opacity-60"
            onClick={() => setPromiseKept(true)}>{zh ? "演示确认 Stripe 付款" : "Simulate confirmed Stripe payment"}</button>
          {promiseKept && <p>{zh ? "时间线 · 已确认付款，承诺已履行" : "Timeline · Payment confirmed, promise kept"}</p>}
        </div>}
        {index === 2 && <div className="space-y-2">
          <p className="text-sm">{zh ? "客户发票争议 · PO 不正确" : "Customer invoice dispute · Incorrect PO"}</p>
          <button type="button" disabled={customerDisputeResolved} className="min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold hover:bg-muted disabled:opacity-60"
            onClick={() => setCustomerDisputeResolved(true)}>{zh ? "演示解决客户争议" : "Resolve sample customer dispute"}</button>
          {customerDisputeResolved && <p>{zh ? "时间线 · 客户争议已解决，Stripe 争议仍开放，催收继续暂停" : "Timeline · Customer dispute resolved. The open Stripe dispute still pauses reminders."}</p>}
        </div>}
        {index === 3 && <div className="space-y-2 border-t border-border pt-3 text-sm">
          <p className="tabular-nums">{zh ? "已报告的转账" : "Reported transfer"} USD 120.00</p>
          <button type="button" disabled={transferVerified} className="min-h-11 rounded-lg border px-3 py-2 font-semibold hover:bg-muted disabled:opacity-60"
            onClick={() => setTransferVerified(true)}>{zh ? "演示核实转账证据" : "Verify sample transfer"}</button>
          {transferVerified && <p>{zh ? "外部付款证据已核实。Stripe 发票余额仍待核对。" : "External evidence verified. The Stripe invoice balance is still pending reconciliation."}</p>}
        </div>}
      </section>
    </div>
  );
}
