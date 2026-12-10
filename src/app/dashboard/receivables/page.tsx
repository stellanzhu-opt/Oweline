import Link from "next/link";
import { notFound } from "next/navigation";
import { getReadyDb } from "@/db";
import { getLang } from "@/i18n";
import { requireOrg } from "@/lib/org";
import { getOrgTier, isReadOnly } from "@/lib/plans/plan";
import { checkOrgAccess } from "@/lib/plans/entitlements";
import { caseActivity } from "@/lib/receivables/activity";
import { copilotDiagnosis } from "@/lib/copilot/diagnosis";
import { copilotEnabled, getCopilotCustomerActivity, getCopilotCustomerSummary } from "@/lib/copilot/customer-summary";
import { buildReceivablesHealth } from "@/lib/reports/receivables-health";
import { findCase, groups, listCases, pageSize, summarizeCases, type Group } from "@/lib/receivables/workbench";
import { OnboardingPanel } from "@/components/receivables/onboarding-panel";
import { ReviewButton } from "./review-button";
import { CaseTelemetry } from "./telemetry";
import { getInvoiceRecoveryEvidence, getRecentRecoverySummary } from "@/lib/reports/recovery-summary";
import { RecoverySummaryPanel } from "@/components/recovery-summary";
import { listReceivableTasks, taskStates, taskWorkflowEnabled } from "@/lib/receivables/tasks";
import { TaskPanel, taskTitle } from "./task-panel";
import { CasePanel } from "./case-panel";
import { getCaseState } from "@/lib/receivables/cases";
import { caseWorkflowEnabled } from "@/lib/receivables/case-rollout";
import { listExternalPayments } from "@/lib/receivables/external-payments";
import { readExternalStripeEvidence } from "@/lib/stripe/external-payment-evidence";
import { ExternalPaymentPanel } from "./external-payment-panel";
import { externalPaymentEnabled } from "./external-payment-rollout";

export const dynamic = "force-dynamic";

const groupLabels: Record<Group, [string, string]> = {
  needs_attention: ["Needs attention", "需处理"],
  reconciliation_needed: ["Needs reconciliation", "待核对"],
  waiting_customer: ["Waiting on customer", "等待客户"],
  waiting_stripe: ["Waiting on Stripe", "等待 Stripe"],
  promise_due: ["Payment promises", "付款承诺"],
  disputed_hold: ["Disputed / on hold", "争议暂停"],
  resolved: ["Resolved", "已解决"],
  upcoming: ["Upcoming", "尚未到期"],
  historical: ["Disconnected history", "已断开连接的历史"],
};

const actions: Record<string, [string, string]> = {
  resolve_paid: ["Resolve case · Stripe shows paid", "结案 · Stripe 显示已付款"],
  reconcile_external_payment: ["Review reported external payments", "核对报告的外部付款"],
  close_case: ["Close or review · Stripe shows void or uncollectible", "关闭或审查 · Stripe 显示作废或核销"],
  historical: ["Historical data · connection inactive", "历史数据 · Stripe 连接未启用"],
  hold_sending: ["Review the sending hold", "核查发送暂停原因"],
  hold_dispute: ["Stop reminders and review the open Stripe dispute", "暂停提醒并核查未关闭的 Stripe 争议"],
  hold_customer_dispute: ["Pause reminders and resolve the customer invoice dispute", "暂停提醒并处理客户发票争议"],
  verify_promise: ["Payment promise due · awaiting verified Stripe status", "付款承诺到期 · 等待核查 Stripe 状态"],
  broken_promise: ["Review the confirmed unmet promise and follow up manually", "复核已确认未履行的付款承诺并人工跟进"],
  review_promise: ["Review the due or overdue payment promise", "核查已到期或逾期的付款承诺"],
  wait_promise: ["Wait until the promised date", "等待承诺日期"],
  authenticate: ["Ask the customer to authenticate the payment", "请客户完成付款认证"],
  update_payment_method: ["Ask the customer to update their payment method", "请客户更新支付方式"],
  request_payment_method: ["Ask the customer to add a payment method", "请客户添加支付方式"],
  wait_retry: ["Wait for a confirmed Stripe retry", "等待已确认的 Stripe 重试"],
  wait_due: ["Wait until the invoice is due", "等待账款到期"],
  review_reminder: ["Review the reminder · an overdue balance remains", "审核提醒 · 有到期未付余额"],
  manual_review: ["Review manually · check payment facts, permissions and contact details", "人工核查 · 请确认付款事实、权限和联系信息"],
};

const zeroDecimal = new Set(["bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg", "rwf", "vnd", "vuv", "xaf", "xof", "xpf"]);
const threeDecimal = new Set(["bhd", "jod", "kwd", "omr", "tnd"]);

function money(value: number | string, currency: string, locale: string) {
  const decimals = zeroDecimal.has(currency) ? 0 : threeDecimal.has(currency) ? 3 : 2;
  return /^\w{3}$/.test(currency)
    ? new Intl.NumberFormat(locale, { style: "currency", currency, currencyDisplay: "code", minimumFractionDigits: decimals, maximumFractionDigits: decimals })
      .format(Number(value) / 10 ** decimals)
    : `${value} ${currency}`;
}

type Params = { state?: string; q?: string; currency?: string; connection?: string; page?: string; invoice?: string; tasks?: string };
export default async function ReceivablesPage({ searchParams }: { searchParams: Promise<Params> }) {
  await getReadyDb();
  const { org, conns } = await requireOrg();
  const recovery = await getRecentRecoverySummary(org.id);
  const sp = await searchParams;
  const taskEnabled = taskWorkflowEnabled(org.id);
  const taskFilter = taskStates.find((status) => status === sp.tasks);
  const taskRows = taskEnabled ? await listReceivableTasks(org.id, taskFilter) : [];
  const zh = (await getLang()) === "zh";
  const t = (en: string, cn: string) => zh ? cn : en;
  const locale = zh ? "zh-CN" : "en-US";
  let zone = org.timezone;
  try { new Intl.DateTimeFormat(locale, { timeZone: zone }); } catch { zone = "UTC"; }
  const date = (value: Date | string | null) => value ? new Intl.DateTimeFormat(locale, { timeZone: zone, dateStyle: "medium" }).format(new Date(value)) : "—";
  const state = groups.find((group) => group === sp.state) ?? "needs_attention";
  const page = Math.min(10_000, Math.max(1, Number.parseInt(sp.page ?? "", 10) || 1));
  const q = sp.q?.slice(0, 100).trim();
  const currency = /^[a-z]{3}$/.test(sp.currency ?? "") ? sp.currency : undefined;
  const connection = conns.find((conn) => conn.id === sp.connection)?.id;
  const now = new Date();
  const showCopilot = copilotEnabled(org.id);
  const [summary, rows, detail] = await Promise.all([
    summarizeCases(org.id, now, zone),
    listCases(org.id, now, zone, { state, q, currency, connection, page }),
    sp.invoice ? findCase(org.id, sp.invoice, now, zone) : null,
  ]);
  if (sp.invoice && !detail) notFound();
  const [activity, entitlement, caseState, approvalAccess, externalPayments] = detail
    ? await Promise.all([caseActivity(org.id, detail.id), getOrgTier(org.id), getCaseState(org.id, detail.id), checkOrgAccess(org.id, "approve"), listExternalPayments(org.id, detail.id)])
    : [[], null, null, null, []];
  const [customerSummary, weeklyHealth, customerActivity] = await Promise.all([
    showCopilot && detail ? getCopilotCustomerSummary(org.id, detail.id, now) : [],
    showCopilot ? buildReceivablesHealth(org.id, now) : null,
    showCopilot && detail ? getCopilotCustomerActivity(org.id, detail.id) : [],
  ]);
  const delivery = activity.find(({ kind }) => kind === "delivery");
  const diagnosis = showCopilot && detail ? copilotDiagnosis(detail, now, delivery) : null;
  const canReviewExternal = Boolean(externalPaymentEnabled(org.id) && entitlement && !isReadOnly(entitlement.tier) && approvalAccess?.allowed);
  const paymentEvidence = detail ? await getInvoiceRecoveryEvidence(org.id, detail.id) : [];
  const stripeEvidence = detail && canReviewExternal && externalPayments.some((row) => row.status === "verified" && !row.stripeInvoicePaymentId)
    ? await readExternalStripeEvidence(org.id, detail.id) : null;
  const externalCandidates = stripeEvidence?.status === "available" ? stripeEvidence.candidates.filter((row) => row.kind === "payment_record") : [];
  const activeIds = new Set(conns.filter((conn) => conn.status === "active").map((conn) => conn.id));
  const active = summary.filter((item) => activeIds.has(item.connection_id));
  const total = (group: Group) => active.filter((row) => row.state === group).reduce((count, row) => count + row.count, 0);
  const counts = {
    open: active.reduce((n, x) => n + x.open, 0),
    overdue: active.reduce((n, x) => n + x.overdue, 0),
    failed: active.reduce((n, x) => n + x.failed, 0),
    customerAction: total("waiting_customer"),
    waitingStripe: total("waiting_stripe"),
    promises: total("promise_due"),
    disputes: active.reduce((n, x) => n + x.disputes, 0),
    actionable: active.reduce((n, x) => n + x.actionable, 0),
  };
  const totals = new Map<string, number>();
  for (const item of active) totals.set(item.currency, (totals.get(item.currency) ?? 0) + Number(item.balance));
  const href = (patch: Params) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries({ state, page: String(page), q, currency, connection, tasks: sp.tasks, ...patch })) {
      if (value) params.set(key, value);
    }
    return `/dashboard/receivables?${params}`;
  };

  return <div className="space-y-6">
    <CaseTelemetry invoiceId={detail?.id} />
    {recovery && <RecoverySummaryPanel summary={recovery} zh={zh} />}
    {taskEnabled && <section className="space-y-2 rounded border p-4" aria-label={t("Task queue", "任务队列")}>
      <h2 className="font-semibold">{t("Task queue", "任务队列")}</h2>
      <nav className="flex flex-wrap gap-2">
        <Link href={href({ tasks: undefined })}>{t("Active", "进行中及待处理")}</Link>
        {taskStates.map((status) => <Link aria-current={taskFilter === status ? "page" : undefined} key={status} href={href({ tasks: status })}>{status}</Link>)}
      </nav>
      <ul>{taskRows.map(({ task, reference }) => <li key={task.id}>
        <Link className="underline" href={href({ invoice: task.invoiceId })}>{taskTitle(task, zh)}</Link>
        {" · "}{reference}{" · "}{task.status}{" · "}{date(task.snoozedUntil ?? task.dueAt)}
      </li>)}</ul>
      {!taskRows.length && <p>{t("No tasks in this view.", "此视图暂无任务。")}</p>}
    </section>}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold">{t("Receivables workbench", "应收账款工作台")}</h1>
      <Link href="/dashboard/invoices" className="underline">{t("Browse and export invoices", "浏览与导出发票")}</Link>
    </div>
    <OnboardingPanel conns={conns} orgId={org.id} counts={counts} />
    <section aria-label={t("Receivables overview", "应收总览")} className="rounded-lg border bg-card p-4">
      <h2 className="font-semibold">{t("Outstanding balance", "未付余额")}</h2>
      <div className="flex flex-wrap gap-3 py-2">{[...totals].sort().map(([code, value]) => <span key={code}>{money(value, code, locale)}</span>)}</div>
      <p>{t("Needs attention", "需处理")} {total("needs_attention")} · {t("30+ days overdue", "逾期 30 天以上")} {active.reduce((n, row) => n + row.overdue30, 0)} · {t("Paid in last 30 days", "近 30 天已付款")} {active.reduce((n, row) => n + row.paid, 0)} · {t("Voided", "已作废")} {active.reduce((n, row) => n + row.voided, 0)} · {t("Uncollectible", "已核销")} {active.reduce((n, row) => n + row.uncollectible, 0)} · {t("Promises", "承诺")} {counts.promises} · {t("Disputes", "争议")} {counts.disputes}</p>
    </section>
    <nav aria-label={t("Action queue", "动作队列")} className="flex flex-wrap gap-2">
      {groups.map((group) => <Link prefetch={false} key={group} href={href({ state: group, page: "1" })} aria-current={state === group ? "page" : undefined}
        className={`rounded border px-3 py-2 text-sm ${state === group ? "bg-primary text-primary-foreground" : "bg-card"}`}>{groupLabels[group][zh ? 1 : 0]}</Link>)}
    </nav>
    <form method="get" action="/dashboard/receivables" className="flex flex-wrap gap-2">
      <input type="hidden" name="state" value={state} />
      <input className="rounded border bg-card px-2" name="q" defaultValue={q} aria-label={t("Search", "搜索")} placeholder={t("Invoice or customer", "发票或客户")} maxLength={100} />
      <select name="connection" aria-label={t("Connection", "连接")} defaultValue={connection ?? ""} className="rounded border bg-card px-2">
        <option value="">{t("All connections", "全部连接")}</option>
        {conns.map((conn) => <option key={conn.id} value={conn.id}>{conn.label ?? conn.stripeAccountId ?? t("Stripe connection", "Stripe 连接")}</option>)}
      </select>
      <select name="currency" aria-label={t("Currency", "币种")} defaultValue={currency ?? ""} className="rounded border bg-card px-2">
        <option value="">{t("All currencies", "全部币种")}</option>
        {[...new Set(summary.map((row) => row.currency))].sort().map((code) => <option key={code} value={code}>{code.toUpperCase()}</option>)}
      </select>
      <button className="rounded border px-3 py-2">{t("Filter", "筛选")}</button>
    </form>
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full text-left text-sm">
        <thead><tr>{[t("Customer / invoice", "客户与发票"),t("Remaining", "剩余未付"),t("Due date", "到期日"),t("Next action", "下一步"),t("Owner / latest activity", "负责人及最近活动"),t("Stripe sync", "Stripe 同步")].map((heading) => <th className="p-3" key={heading}>{heading}</th>)}</tr></thead>
        <tbody>{rows.slice(0, pageSize).map((row) => <tr key={row.id} className="border-t align-top">
          <td className="p-3"><Link className="underline" prefetch={false} href={href({ invoice: row.id })}>{row.customer_name ?? (row.email || t("Customer name unavailable", "客户姓名缺失"))}</Link><div>{row.stripe_invoice_id}</div></td>
          <td className="p-3 whitespace-nowrap">{money(row.amount_remaining, row.currency, locale)}</td>
          <td className="p-3">{date(row.due_date)}{row.age > 0 && row.status === "open" ? <div>{row.age} {t("days overdue", "天逾期")}</div> : null}</td>
          <td className="p-3">{actions[row.action][zh ? 1 : 0]}<div>{row.failure_category ?? "—"}</div></td>
          <td className="p-3">{t("Unassigned", "未分配")}<div>{date(row.last_activity)}</div></td>
          <td className="p-3">{row.sync_status ?? "—"}<div>{date(row.last_sync_at)}</div></td>
        </tr>)}</tbody>
      </table>
      {!rows.length && <p className="p-4">{t("No records in this queue.", "当前队列没有记录。")}</p>}
    </div>
    <div className="flex gap-4">{page > 1 && <Link href={href({ page: String(page - 1) })}>{t("Previous", "上一页")}</Link>}{rows.length > pageSize && <Link href={href({ page: String(page + 1) })}>{t("Next", "下一页")}</Link>}</div>
    {weeklyHealth && <section aria-label={t("Copilot weekly overview", "Copilot 每周概览")} className="rounded border p-3">
      <h2 className="font-semibold">{t("Copilot weekly overview", "Copilot 每周概览")}</h2>
      <p>{t("Affected open invoices", "受影响的开放发票")} {weeklyHealth.exceptions} · {t("Active promises", "有效承诺")} {weeklyHealth.promises} · {t("Due tasks", "到期任务")} {weeklyHealth.dueTasks}</p>
      <p>{t("Connections needing review", "需要核查的连接")} {weeklyHealth.syncIssues} · {t("Delivery failures or unknown results in the last 7 days", "近 7 天投递失败或结果未知")} {weeklyHealth.deliveryFailures}</p>
    </section>}
    {detail && <div className="fixed inset-0 z-50 bg-black/40 sm:flex sm:justify-end">
      <section aria-label={t("Invoice details", "账款详情")} className="h-full overflow-y-auto bg-background p-6 sm:w-[min(100%,40rem)]">
        <Link className="underline" href={href({})}>{t("Back to queue", "返回队列")}</Link>
        <h2 className="mt-4 text-xl font-semibold">{detail.customer_name ?? detail.stripe_invoice_id}</h2>
        <p>{detail.stripe_invoice_id} · {detail.status} · {money(detail.amount_remaining, detail.currency, locale)}</p>
        <p className="mt-3 font-medium">{actions[detail.action][zh ? 1 : 0]}</p>
        {diagnosis && <section aria-label={t("Copilot diagnosis", "Copilot 诊断")} className="my-3 space-y-2 rounded border p-3">
          <h3 className="font-semibold">{t("Copilot diagnosis", "Copilot 诊断")}</h3>
          <p>{t("Next step", "下一步")} · {actions[diagnosis.recommendedAction][zh ? 1 : 0]}</p>
          <p>{t("Failure category", "失败类别")} · {diagnosis.failureCategory} · {t("Evidence confidence", "证据等级")} {diagnosis.confidence} · {t("Urgency", "紧急程度")} {diagnosis.urgency}</p>
          {diagnosis.recommendedAction === "manual_review" && <p>{t(
            "Review Stripe payment context and the collection record before choosing a customer action.",
            "请先核查 Stripe 付款上下文和跟进记录，再决定是否需要客户操作。",
          )}</p>}
          {diagnosis.customerActionRequired && <p>{t("Customer action is required.", "需要客户采取行动。")}</p>}
          <details>
            <summary>{t("Diagnosis evidence", "诊断依据")}</summary>
            <ul>{diagnosis.evidence.map(({ field, value }) => <li key={field}>{field.replaceAll("_", " ")} · {value}</li>)}</ul>
          </details>
          <h4 className="font-medium">{t("Customer account summary", "客户账款摘要")}</h4>
          {customerSummary.length ? <ul>{customerSummary.map((item) => <li key={item.currency}>
            {money(Number(item.outstanding), item.currency, locale)} · {item.open} {t("open", "开放")} · {item.overdue} {t("overdue", "逾期")}
          </li>)}</ul> : <p>{t("No open invoices are recorded for this customer on this connection.", "此连接未记录该客户的开放发票。")}</p>}
          <p>{t("Most recent delivery evidence", "最近沟通证据")} · {delivery ? `${delivery.label} · ${date(delivery.at)}`
            : t("No delivery record on this invoice.", "此账款没有投递记录。")}</p>
          {customerActivity.length > 0 && <details>
            <summary>{t("Recent customer activity", "客户近期活动")}</summary>
            <ul>{customerActivity.map((item, index) => <li key={index}>{item.label.replaceAll("_", " ")} · {date(item.at)}</li>)}</ul>
          </details>}
          {["authenticate", "update_payment_method", "request_payment_method", "review_reminder"].includes(diagnosis.recommendedAction)
            && <Link className="underline" href="/dashboard/approvals">{t("Review reminder drafts", "查看提醒草稿")}</Link>}
        </section>}
        <dl className="my-4 grid grid-cols-2 gap-2 text-sm">
          <dt>{t("Due date", "到期日")}</dt><dd>{date(detail.due_date)}</dd>
          <dt>{t("Email", "邮箱")}</dt><dd>{detail.email || t("No usable recipient", "缺少可用的收件人")}</dd>
          <dt>{t("Latest failure", "最近失败")}</dt><dd>{detail.decline_code ?? detail.failure_category ?? "—"}</dd>
          <dt>{t("Payment attempts", "付款尝试次数")}</dt><dd>{detail.attempts ?? "—"}</dd>
          <dt>{t("Next Stripe attempt", "下次 Stripe 重试")}</dt><dd>{date(detail.next_attempt ? new Date(Number(detail.next_attempt) * 1000) : null)}</dd>
          <dt>{t("Payment promise", "付款承诺")}</dt><dd>{date(detail.promised_date)}</dd>
          <dt>{t("Known Stripe dispute", "已知 Stripe 争议")}</dt><dd>{detail.dispute_open ? t("Open", "未关闭") : "—"}</dd>
          <dt>{t("Reviewed", "已审阅")}</dt><dd>{date(detail.reviewed_at)}</dd>
        </dl>
        {detail.status === "open" && detail.state !== "historical" && entitlement && !isReadOnly(entitlement.tier) && entitlement.tier.features.dashboards && !detail.reviewed_at && <ReviewButton invoiceId={detail.id} version={detail.projection_version}
          label={t("Mark reviewed", "标记已审阅")} failure={t("Could not record your review. Try again.", "无法记录审阅，请重试。")} />}
        {caseState && <CasePanel state={caseState} invoiceId={detail.id} currency={detail.currency} timeZone={zone} stripeDispute={detail.dispute_open}
          canEdit={caseWorkflowEnabled(org.id) && detail.status === "open" && detail.amount_remaining > 0 && detail.state !== "historical"
            && !!entitlement && !isReadOnly(entitlement.tier) && approvalAccess?.allowed === true} zh={zh} />}
        {caseState && (taskEnabled || caseState.tasks.length > 0) && <TaskPanel rows={caseState.tasks} invoiceId={detail.id} zh={zh} zone={zone}
          canEdit={taskEnabled && detail.status === "open" && detail.amount_remaining > 0 && detail.state !== "historical"
            && !!entitlement && !isReadOnly(entitlement.tier) && approvalAccess?.allowed === true} />}
        <ExternalPaymentPanel invoiceId={detail.id} currency={detail.currency} rows={externalPayments} candidates={externalCandidates}
          zh={zh} canReview={canReviewExternal} canReport={canReviewExternal && detail.status === "open" && detail.amount_remaining > 0 && detail.state !== "historical"} financial={(amount, currency) => money(amount, currency, locale)} />
        {detail.status === "open" && detail.amount_remaining > 0 && !detail.external_payment_pending && detail.state !== "disputed_hold" && !["wait_promise", "verify_promise"].includes(detail.action) && detail.state !== "historical" &&
          <a className="my-3 mr-4 inline-block underline" href={`/dashboard/invoices/${detail.id}/recovery`}>{t("Open verified billing destination", "打开已验证的付款入口")}</a>}
        <Link className="my-3 inline-block underline" href="/dashboard/approvals">{t("Open approvals", "打开审批")}</Link>
        <h3 className="font-semibold">{t("Activity", "活动记录")}</h3>
        <ul className="space-y-2 text-sm">{activity.slice(0, 100).map((item, i) => <li key={i}>{date(item.at)} · {item.kind} · {item.label}</li>)}</ul>
        {paymentEvidence.length > 0 && <section className="mt-4 space-y-2">
          <h3 className="font-semibold">{t("Payment ledger evidence", "付款台账证据")}</h3>
          <ul className="space-y-2 text-sm">{paymentEvidence.map((row) => <li key={row.id}>
            {date(row.at)} · {money(row.amount, row.currency, locale)} · {row.kind} · {row.attribution ?? "unattributed"} · {row.confidence ?? "unknown"} {row.ruleVersion ? `· v${row.ruleVersion}` : ""}
          </li>)}</ul>
        </section>}
        {activity.length > 100 && <p>{t("Showing the 100 most recent events.", "显示最近 100 条活动。")}</p>}
      </section>
    </div>}
  </div>;
}
