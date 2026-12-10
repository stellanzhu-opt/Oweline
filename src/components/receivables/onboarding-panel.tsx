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

export async function OnboardingPanel({ conns, orgId, counts, actionable }: {
  conns: Connection[];
  orgId: string;
  counts?: Counts;
  actionable?: number;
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
  const metrics = counts ? [
    [zh ? "开放" : "Open", counts.open], [zh ? "逾期" : "Overdue", counts.overdue],
    [zh ? "付款失败" : "Failed payment", counts.failed], [zh ? "需要客户行动" : "Customer action", counts.customerAction],
    [zh ? "等待 Stripe 重试" : "Waiting for Stripe", counts.waitingStripe],
    [zh ? "付款承诺" : "Promises", counts.promises], [zh ? "争议" : "Disputes", counts.disputes],
  ] as const : [];
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4" aria-labelledby="receivables-health">
      <h2 id="receivables-health" className="font-semibold">{zh ? "应收健康检查" : "Receivables health check"}</h2>
      {connections.length === 0
        ? <Link className="text-primary underline" href="/dashboard/settings/connections">{zh ? "连接 Stripe（只读）" : "Connect Stripe (read only)"}</Link>
        : <ul className="space-y-1 text-sm">{connections.map(({ id, name, sync }) => <li key={id}>{name} · {statuses[sync]}</li>)}</ul>}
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
