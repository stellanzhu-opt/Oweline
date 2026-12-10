import { CaseForm } from "./case-form";
import type { getCaseState } from "@/lib/receivables/cases";

const sources = [["email", "Email", "邮件"], ["phone", "Phone", "电话"],
  ["meeting", "Meeting", "会议"], ["manual", "Manual", "手动"]] as const;
const reasons = [["amount", "Amount", "金额"], ["delivery", "Delivery", "交付"], ["invoice_revision", "Invoice revision", "发票修订"],
  ["po", "Purchase order", "采购订单"], ["contract", "Contract", "合同"], ["internal_approval", "Internal approval", "内部审批"], ["other", "Other", "其他"]] as const;

export function CasePanel({ state, invoiceId, currency, timeZone, stripeDispute, canEdit, zh }: {
  state: Awaited<ReturnType<typeof getCaseState>>;
  invoiceId: string;
  currency: string;
  timeZone: string;
  stripeDispute: boolean;
  canEdit: boolean;
  zh: boolean;
}) {
  const t = (en: string, cn: string) => zh ? cn : en;
  const promise = state.cases.find((item) => item.kind === "promise" && item.status === "active");
  const dispute = state.cases.find((item) => item.kind === "dispute" && item.status === "open");
  const pause = state.cases.find((item) => item.kind === "internal_hold" && item.status === "active");
  const readableDate = (value: Date) => new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", { dateStyle: "medium", timeZone }).format(value);
  const promiseProps = { invoiceId, zh, caseId: promise?.id, version: promise?.version };
  const disputeProps = { invoiceId, zh, caseId: dispute?.id, version: dispute?.version };

  return <section className="my-4 space-y-4" aria-label={t("Case management", "案件管理")}>
    <h3 className="font-semibold">{t("Case management", "案件管理")}</h3>
    {stripeDispute && <p>{t("Stripe payment dispute is open.", "Stripe 支付争议仍开放。")}{" "}
      <a className="underline" href="https://dashboard.stripe.com/disputes" target="_blank" rel="noreferrer">{t("Open Stripe disputes", "打开 Stripe 争议")}</a></p>}
    {promise && <p>{t("Payment promise pauses reminders until verified.", "付款承诺在核查完成前暂停提醒。")} {promise.dueDate}</p>}
    {promise?.retryAt && <p>{t("Stripe status could not be confirmed. Next check", "未能确认 Stripe 状态，下次核查")} · {readableDate(promise.retryAt)}</p>}
    {dispute && <p>{t("Customer invoice dispute pauses reminders.", "客户发票争议暂停提醒。")} {dispute.note}</p>}
    {pause?.dueAt && pause.dueAt > new Date() && <p>{t("Internal sending pause", "内部发送暂停")} · {pause.dueDate}</p>}
    {canEdit && <details>
      <summary className="cursor-pointer font-medium">{promise ? t("Edit payment promise", "编辑付款承诺") : t("Record payment promise", "记录付款承诺")}</summary>
      <CaseForm key={promise?.version ?? "new"} {...promiseProps} change={promise ? "update_promise" : "create_promise"}
        label={t("Save payment promise", "保存付款承诺")}>
        <label>{t("Promise date", "承诺日期")} <input type="date" name="dueDate" required defaultValue={promise?.dueDate ?? ""} /></label>
        <label>{t("Amount in minor units", "金额（最小货币单位）")} ({currency.toUpperCase()}) <input name="amount" type="number" min="1" step="1" required defaultValue={promise?.amount ?? ""} /></label>
        <label>{t("Source", "来源")} <select name="source" defaultValue={promise?.source ?? "manual"}>
          {sources.map(([value, en, cn]) => <option value={value} key={value}>{t(en, cn)}</option>)}</select></label>
        <label>{t("Follow-up date", "跟进日期")} <input type="date" name="followupDate" defaultValue={promise?.followupDate ?? ""} /></label>
        <label>{t("Note", "摘要")} <textarea name="note" maxLength={1000} defaultValue={promise?.note ?? ""} /></label>
      </CaseForm>
      {promise && <CaseForm {...promiseProps} change="cancel_promise" label={t("Cancel payment promise", "取消付款承诺")}>
        <label>{t("Cancellation reason", "取消原因")} <textarea name="reason" required maxLength={300} /></label>
      </CaseForm>}
    </details>}
    {canEdit && <details>
      <summary className="cursor-pointer font-medium">{dispute ? t("Manage customer invoice dispute", "处理客户发票争议") : t("Open customer invoice dispute", "登记客户发票争议")}</summary>
      <CaseForm key={dispute?.version ?? "new"} {...disputeProps} change={dispute ? "update_dispute" : "open_dispute"}
        label={t("Save customer invoice dispute", "保存客户发票争议")}>
        <label>{t("Dispute category", "争议类型")} <select name="source" defaultValue={dispute?.source ?? "amount"}>
          {reasons.map(([value, en, cn]) => <option value={value} key={value}>{t(en, cn)}</option>)}</select></label>
        <label>{t("Note", "摘要")} <textarea name="note" maxLength={1000} defaultValue={dispute?.note ?? ""} /></label>
      </CaseForm>
      {dispute && <CaseForm {...disputeProps} change="resolve_dispute" label={t("Resolve customer invoice dispute", "解决客户发票争议")}>
        <label>{t("Resolution reason", "解决原因")} <textarea name="reason" required maxLength={300} /></label>
      </CaseForm>}
    </details>}
    {state.cases.some((item) => item.status !== "open" && item.status !== "active") && <details>
      <summary className="cursor-pointer font-medium">{t("Previous case records", "历史案件记录")}</summary>
      <ul className="space-y-1 text-sm">{state.cases.filter((item) => item.status !== "open" && item.status !== "active").map((item) =>
        <li key={item.id}>{readableDate(item.updatedAt)} · {item.kind} · {item.status}{item.reason ? ` · ${item.reason}` : ""}</li>)}</ul>
    </details>}
  </section>;
}
