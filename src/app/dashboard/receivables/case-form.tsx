"use client";

import { useRef, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { changeReceivableCase } from "./case-mutations";
import { changeExternalPayment } from "./external-payment-actions";
import { changeReceivableTask } from "./task-actions";

const subscribe = () => () => {};

export function CaseForm({ invoiceId, change, caseId, version, children, label, zh, external, task }: {
  invoiceId: string;
  change: string;
  caseId?: string;
  version?: number;
  children?: React.ReactNode;
  label: string;
  zh: boolean;
  external?: boolean;
  task?: boolean;
}) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const [error, setError] = useState("");
  const request = useRef<{ signature: string; key: string } | null>(null);
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  return <form className="grid gap-2 rounded border p-3 text-sm" onSubmit={(event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    data.set("invoiceId", invoiceId);
    data.set("change", change);
    if (caseId) data.set("caseId", caseId);
    if (version !== undefined) data.set("version", String(version));
    const signature = JSON.stringify([...data]);
    if (request.current?.signature !== signature) request.current = { signature, key: crypto.randomUUID() };
    data.set("requestKey", request.current.key);
    setError("");
    run(async () => {
      try {
        const submit = task ? changeReceivableTask : external ? changeExternalPayment : changeReceivableCase;
        const outcome = await submit(data);
        if (outcome === "applied" || outcome === "duplicate") {
          router.refresh();
          return;
        }
        setError(outcome === "stripe_unconfirmed" ? (zh ? "暂无法确认此 Stripe 付款。请同步 Stripe 后刷新重试，催收保持暂停。" : "This Stripe payment could not be confirmed. Sync Stripe, then refresh and retry. Reminders remain paused.")
          : outcome === "conflict" ? (zh ? "记录已更新或存在重复凭证，请刷新后核查。" : "The record changed or the reference is already in use.")
          : (zh ? "无法保存，请检查输入和案件状态。" : "Unable to save. Check the fields and case status."));
      } catch {
        setError(zh ? "保存失败，请重试。" : "Unable to save. Try again.");
      }
    });
  }}>
    {children}
    <button type="submit" disabled={!hydrated || pending} className="w-fit rounded border px-3 py-2">{label}</button>
    {error && <p role="alert">{error}</p>}
  </form>;
}
