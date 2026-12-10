import Link from "next/link";
import { CaseForm } from "./case-form";
import type { listExternalPayments } from "@/lib/receivables/external-payments";

type Evidence = Awaited<ReturnType<typeof listExternalPayments>>[number];
type Candidate = { id: string; amount: number; currency: string; paidAt: string | Date | null; kind: string };

export function ExternalPaymentPanel({ invoiceId, currency, rows, candidates, canReport, canReview, zh, financial }: {
  invoiceId: string;
  currency: string;
  rows: Evidence[];
  candidates: Candidate[];
  canReport: boolean;
  canReview: boolean;
  zh: boolean;
  financial: (amount: number, currency: string) => string;
}) {
  if (!rows.length && !canReport) return null;
  const t = (en: string, cn: string) => zh ? cn : en;
  const statuses: Record<string, string> = {
    reported: t("Reported", "已报告"), pending_reconciliation: t("Pending review", "待核实"), verified: t("Verified", "已核实"),
    rejected: t("Rejected", "已拒绝"), revoked: t("Revoked", "已撤销"),
  };
  const methods: Record<string, string> = {
    bank_transfer: t("Bank transfer", "银行转账"), check: t("Check", "支票"), other: t("Other", "其他"),
  };
  function report(previous?: Evidence) {
    return <CaseForm external invoiceId={invoiceId} change="report" zh={zh} label={t("Save external payment", "保存外部付款")}>
      {previous && <input type="hidden" name="replacesId" value={previous.id} />}
      <label className="grid gap-1">{t("Amount in currency minor units", "到账金额（币种最小单位）")} · {currency.toUpperCase()}
        <input className="rounded border p-2" name="amount" inputMode="numeric" pattern="[0-9]+" required defaultValue={previous?.amount} /></label>
      <label className="grid gap-1">{t("Payment date", "付款日期")}<input className="rounded border p-2" type="date" name="paidOn" required defaultValue={previous?.paidOn} /></label>
      <label className="grid gap-1">{t("Payment method", "付款方式")}<select className="rounded border p-2" name="method" defaultValue={previous?.method}>
        {Object.entries(methods).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label className="grid gap-1">{t("Transaction reference", "交易参考号")}<input className="rounded border p-2" name="reference" maxLength={120} defaultValue={previous?.reference ?? ""} /></label>
      <label className="grid gap-1">{t("Supporting note", "支持说明")}<textarea className="rounded border p-2" name="note" maxLength={2000} defaultValue={previous?.note ?? ""} /></label>
      <p>{t("Provide a transaction reference or supporting note.", "请填写交易参考号或支持说明。")}</p>
    </CaseForm>;
  }
  const reason = <label className="grid gap-1">{t("Reason", "原因")}<input className="rounded border p-2" name="reason" required maxLength={300} /></label>;
  const awaiting = rows.some((row) => ["reported", "pending_reconciliation", "verified"].includes(row.status) && !row.stripeInvoicePaymentId);
  return <section className="my-5 space-y-3" aria-label={t("External payments", "外部付款")}>
    <h3 className="font-semibold">{t("External payments", "外部付款")}</h3>
    {awaiting && <p className="text-sm">{t("External payment reconciliation pauses reminders.", "外部付款待核对，催收已暂停。")}</p>}
    {canReport && <details><summary className="cursor-pointer underline">{t("Report external payment", "报告外部付款")}</summary>{report()}</details>}
    {rows.map((row) => {
      const pending = row.status === "reported" || row.status === "pending_reconciliation";
      const verified = row.status === "verified";
      const matching = candidates.filter((item) => item.currency === row.currency && item.amount <= row.amount);
      const form = (change: string, label: string, children?: React.ReactNode) => <CaseForm external invoiceId={invoiceId} caseId={row.id} version={row.version} change={change} label={label} zh={zh}>{children}</CaseForm>;
      return <article key={row.id} className="space-y-2 rounded border p-3" aria-label={row.reference ?? row.id}>
        <p className="font-medium">{financial(row.amount, row.currency)} · {statuses[row.status]} · {row.paidOn}</p>
        <p>{methods[row.method]} · {row.reference}</p>
        {row.note && <p className="whitespace-pre-wrap">{row.note}</p>}
        {row.stripeInvoicePaymentId && <p>{t("Matched in Stripe", "已与 Stripe 核对")} · {row.stripeAmount != null && financial(row.stripeAmount, row.currency)}
          {row.stripeAmount != null && row.amount > row.stripeAmount && <> · {t("Amount above the matched payment", "超过已核对付款的金额")} {financial(row.amount - row.stripeAmount, row.currency)}</>}</p>}
        {verified && !row.stripeInvoicePaymentId && <p>{t("Awaiting Stripe match", "待匹配 Stripe 付款")}</p>}
        {row.reason && <p>{t("Reason", "原因")} · {row.reason}</p>}
        {canReview && pending && <>
          {row.status === "reported" && form("start_review", t("Start payment review", "开始核实"))}
          {row.status === "pending_reconciliation" && <details><summary>{t("Verify external payment", "核实外部付款")}</summary>{form("verify", t("Confirm verification", "确认核实"), reason)}</details>}
          <details><summary>{t("Reject report", "拒绝报告")}</summary>{form("reject", t("Confirm rejection", "确认拒绝"), reason)}</details>
        </>}
        {canReview && verified && <>
          {!row.stripeInvoicePaymentId && (matching.length
            ? form("match", t("Confirm Stripe match", "确认 Stripe 核对"), <>
              <label className="grid gap-1">{t("Stripe payment", "Stripe 付款")}<select className="rounded border p-2" name="stripeInvoicePaymentId" required>
                <option value="">{t("Select a payment", "选择付款")}</option>
                {matching.map(({ id, amount, paidAt, kind }) => <option key={id} value={id}>{id} · {financial(amount, row.currency)} · {paidAt ? new Date(paidAt).toISOString().slice(0, 10) : ""} · {kind}</option>)}
              </select></label>{reason}</>)
            : <p>{t("No eligible Stripe payment is available. Verify the invoice in Stripe and refresh this page.", "暂无可核对的 Stripe 付款，请在 Stripe 核对发票后刷新本页。")} <Link className="underline" href="https://dashboard.stripe.com/invoices" target="_blank" rel="noreferrer">Stripe Dashboard</Link></p>)}
          <details><summary>{t("Revoke verification", "撤销核实")}</summary>{form("revoke", t("Confirm revocation", "确认撤销"), reason)}</details>
        </>}
        {canReport && ["rejected", "revoked"].includes(row.status) && <details><summary>{t("Report corrected payment", "报告更正后的付款")}</summary>{report(row)}</details>}
      </article>;
    })}
  </section>;
}
