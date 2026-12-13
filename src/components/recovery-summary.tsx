import type { RecoverySummary } from "@/lib/reports/recovery-summary";
import { formatMoney } from "@/lib/utils";

export function RecoverySummaryPanel({ summary, zh }: { summary: RecoverySummary; zh: boolean }) {
  return <section className="rounded-xl border bg-card p-4" aria-label={zh ? "付款证据" : "Payment evidence"}>
    <h2 className="font-semibold">{zh ? "付款证据" : "Payment evidence"} · {summary.basis === "ledger" ? (zh ? "逐笔台账" : "Ledger") : "Legacy"}</h2>
    <p className="text-sm text-muted-foreground">
      {summary.from.slice(0, 10)} — {summary.to.slice(0, 10)} UTC ({zh ? "不含结束日" : "end exclusive"})
      {Boolean(summary.ruleVersions?.length) && ` · ${zh ? "归因规则版本" : "Attribution rule versions"} ${summary.ruleVersions.join(", ")}`}
    </p>
    {!summary.complete && <p className="text-sm">{zh ? "本期扫描覆盖待确认。以下为已观察小计。" : "Period coverage is incomplete. Observed subtotals are shown."}</p>}
    {!summary.balanced && <p className="text-sm">{zh ? "仍有账款差额或本期付款来源待核对。" : "Invoice balances or payment sources still require reconciliation."}</p>}
    <ul className="space-y-2">
      {summary.currencies.map((row) => {
        const money = (amount: number) => formatMoney(amount, row.currency);
        return <li key={row.currency} className="text-sm">
          <strong>{row.currency.toUpperCase()}</strong>
          {" · "}{zh ? "Stripe 收款" : "Stripe collected"} {money(row.stripe)}
          {" · "}{zh ? "外部付款" : "External payments"} {money(row.external)}
          {" · "}{zh ? "观察到 Oweline 跟进" : "Oweline follow-up observed"} {money(row.oweline)}
          {" · "}{zh ? "人工跟进" : "Manual follow-up"} {money(row.manual)}
          {" · "}{zh ? "未观察到 Oweline 跟进" : "No Oweline follow-up observed"} {money(row.noTouch)}
          {" · "}{zh ? "退款 / 贷项 / 超额" : "Refunds / credits / excess"} {money(row.refunds)} / {money(row.credits)} / {money(row.overpaid)}
          {" · "}{zh ? "账款差额 / 本期来源待核对" : "Invoice difference / unidentified source this period"} {money(row.gap)} / {money(row.unknown)}
        </li>;
      })}
    </ul>
  </section>;
}
