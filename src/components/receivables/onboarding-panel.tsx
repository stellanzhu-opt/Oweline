import Link from "next/link";
import type { stripeConnections } from "@/db/schema";
import { getLang } from "@/i18n";
import { businessSendEnabled } from "@/lib/ops-switches";
import { resolveSenderIdentity } from "@/lib/email/sending-identity";
import { recordReceivablesEvent } from "@/lib/receivables-telemetry";
import { stripeSyncState } from "@/lib/stripe/connection-sync";

type Counts = {
  open: number;
  overdue: number;
  failed: number;
  customerAction: number;
  waitingStripe: number;
  promises: number;
  disputes: number;
  actionable: number;
};

type Connection = Pick<typeof stripeConnections.$inferSelect,
  "id" | "label" | "status" | "stripeAccountId" | "lastSyncAt" | "syncStatus" | "syncDetails">;

const STALE_AFTER_MS = 36 * 60 * 60 * 1000;

export async function OnboardingPanel({ conns, orgId, counts, actionable, firstCaseHref }: {
  conns: Connection[];
  orgId: string;
  counts?: Counts;
  actionable?: number;
  firstCaseHref?: string;
}) {
  const zh = await getLang() === "zh";
  const active = conns.filter((connection) => connection.status === "active");
  const now = Date.now();
  const connections = active.map((connection, index) => {
    const sync = stripeSyncState(connection, counts?.open ?? 0);
    const stale = (sync === "complete" || sync === "empty") && connection.lastSyncAt
      && now - connection.lastSyncAt.getTime() > STALE_AFTER_MS;
    return { id: connection.id, name: connection.label || `Stripe ${index + 1}`, sync: stale ? "stale" as const : sync };
  });
  const healthy = connections.length > 0 && connections.every(({ sync }) => sync === "complete" || sync === "empty");
  const firstActionable = actionable ?? counts?.actionable;
  if (healthy) {
    await recordReceivablesEvent({ event: "health_check_completed", orgId, dedupeKey: "first" });
    if (firstActionable !== undefined && firstActionable > 0) {
      await recordReceivablesEvent({ event: "actionable_case_found", orgId, dedupeKey: "first" });
    }
  }
  const sender = active.length > 0 ? await resolveSenderIdentity(orgId, active[0].id) : null;
  const statuses = {
    disconnected: zh ? "已断开" : "Disconnected",
    missing_account: zh ? "无法确认 Stripe 账户归属" : "Stripe account ownership unconfirmed",
    failed: zh ? "同步失败" : "Sync failed",
    partial: zh ? "部分同步，仍有数据未确认" : "Partial sync, some data unconfirmed",
    permission_limited: zh ? "Stripe 读取权限不足" : "Limited Stripe read permissions",
    awaiting: zh ? "等待首次同步" : "Awaiting initial sync",
    complete: zh ? "完整同步" : "Complete sync",
    empty: zh ? "完整同步，范围内无数据" : "Complete sync, no data in scope",
    stale: zh ? "上次完整同步已超过 36 小时" : "Last complete sync over 36 hours ago",
  };
  if (!connections.length) return (
    <section className="space-y-4 rounded-xl border bg-card p-5 sm:p-6" aria-labelledby="receivables-health">
      <div>
        <h2 id="receivables-health" className="text-lg font-semibold">{zh ? "连接 Stripe 后查看你的账款" : "Connect Stripe to see your receivables"}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{zh ? "访问仅限读取。你可以随时断开连接。" : "Access is read-only, and you can disconnect at any time."}</p>
      </div>
      <ol className="list-decimal space-y-1 pl-5 text-sm sm:flex sm:flex-wrap sm:gap-x-9 sm:space-y-0">
        <li>{zh ? "只读连接 Stripe" : "Connect Stripe with read-only access"}</li>
        <li>{zh ? "同步发票和付款事件" : "Sync invoices and payment events"}</li>
        <li>{zh ? "查看第一笔需处理账款" : "Review your first actionable case"}</li>
      </ol>
      <div className="flex flex-wrap gap-2">
        <Link className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground" href="/dashboard/settings/connections">{zh ? "连接 Stripe（只读）" : "Connect Stripe (read only)"}</Link>
        <Link className="inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium" href="/audit/demo">{zh ? "体验示例工作台" : "Explore sample workspace"}</Link>
      </div>
    </section>
  );
  const metrics = counts ? [
    [zh ? "开放" : "Open", counts.open], [zh ? "逾期" : "Overdue", counts.overdue],
    [zh ? "付款失败" : "Failed payment", counts.failed], [zh ? "需要客户行动" : "Customer action", counts.customerAction],
    [zh ? "等待 Stripe 重试" : "Waiting for Stripe", counts.waitingStripe],
    [zh ? "付款承诺" : "Promises", counts.promises], [zh ? "争议" : "Disputes", counts.disputes],
  ] as const : [];
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4" aria-labelledby="receivables-health">
      <h2 id="receivables-health" className="font-semibold">{zh ? "应收健康检查" : "Receivables health check"}</h2>
      <ul className="space-y-1 text-sm">{connections.map(({ id, name, sync }) => <li key={id}>{name} · {statuses[sync]}</li>)}</ul>
      {!healthy && <Link className="text-sm text-primary underline" href="/dashboard/settings/connections">{zh ? "检查连接和同步设置" : "Review connection and sync settings"}</Link>}
      <p className="text-sm text-muted-foreground">{zh
        ? "同步范围包括所有开放发票、最近 120 天创建的终态发票，以及既有本地开放发票的复查。"
        : "Sync covers all open invoices, terminal invoices created in the last 120 days, and previously mirrored open invoices."}</p>
      {counts && active.length > 0 && <dl className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
        {metrics.map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="font-semibold">{value}</dd></div>)}
      </dl>}
      {healthy && firstActionable !== undefined && <p className="text-sm">
        {firstActionable > 0
          ? (zh ? `发现 ${firstActionable} 笔需处理账款，可在下方队列查看建议。` : `${firstActionable} actionable receivables. Review the recommendations in the queue below.`)
          : (zh ? "本次完整同步未发现需处理的异常。" : "No actionable anomalies in the completed sync.")}
      </p>}
      {healthy && firstCaseHref && <Link className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline" href={firstCaseHref}>{zh ? "查看第一笔待处理账款" : "Open the first case"}</Link>}
      {healthy && firstActionable === 0 && <Link className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline" href="/dashboard/invoices">{zh ? "查看全部发票" : "Browse all invoices"}</Link>}
      <details className="space-y-2 text-sm">
        <summary className="cursor-pointer font-medium">{zh ? "上手清单" : "Getting-started checklist"}</summary>
        <ul className="list-disc space-y-1 pl-5">
          <li><Link className="underline" href="/dashboard/settings/email">{sender?.ok
            ? (zh ? "发件身份已验证" : "Sending identity verified")
            : (zh ? "检查发件身份验证" : "Review sending identity verification")}</Link></li>
          <li>{businessSendEnabled()
            ? (zh ? "平台发送已开启。实际发送仍须通过用途及通道检查。" : "Platform sending is enabled. Sends still require purpose and channel approval.")
            : (zh ? "平台发送已暂停，可使用人工草稿。" : "Platform sending is paused. Manual drafts are available.")}</li>
          <li><Link className="underline" href="/dashboard/approvals">{zh ? "检查草稿和收件人后再审批" : "Review the draft and recipients before approving"}</Link></li>
          <li><Link className="underline" href="/dashboard/settings/automation">{zh ? "暂停自动发送" : "Pause automatic sending"}</Link></li>
          <li><Link className="underline" href="/dashboard/settings/connections">{zh ? "断开 Stripe" : "Disconnect Stripe"}</Link></li>
          <li><Link className="underline" href="/dashboard/settings/security">{zh ? "查看工作区数据删除方式" : "Review workspace data deletion options"}</Link></li>
        </ul>
      </details>
    </section>
  );
}
