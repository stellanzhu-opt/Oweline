import Link from "next/link";
import { getReadyDb, db } from "@/db";
import { invoices, customers, paymentFailures, dunningEvents, emailOutbox } from "@/db/schema";
import { eq, sql, desc } from "drizzle-orm";
import { daysBetween, formatUsd } from "@/lib/utils";
import { getDemoOrg } from "@/lib/audit";
import { runReconcileAction, simulateEventAction, runDunningNowAction, simulateRecoveryAction } from "@/app/actions";
import { Card, CardContent, CardHeader, CardTitle, StatCard, Button, Badge, Table, Th, Td } from "@/components/ui";
import { AgingChart } from "@/components/aging-chart";
import { getLang, createT, type DictKey } from "@/i18n";

export const dynamic = "force-dynamic";

const STATUS_VARIANT: Record<string, "success" | "warning" | "muted"> = {
  sent: "success",
  awaiting_approval: "warning",
};

export default async function OverviewPage() {
  await getReadyDb();
  await getDemoOrg();
  const lang = await getLang();
  const t = createT(lang);

  const allInv = await db
    .select({ inv: invoices, cust: customers })
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId));

  let outstanding = 0, overdue = 0;
  const buckets = [
    { label: "0–30d", max: 30, amount: 0 },
    { label: "31–60d", max: 60, amount: 0 },
    { label: "61+d", max: Infinity, amount: 0 },
  ];
  for (const { inv } of allInv) {
    if (inv.status !== "open") continue;
    outstanding += inv.amountDue;
    const over = daysBetween(new Date(), inv.dueDate);
    if (over > 0) {
      overdue += inv.amountDue;
      buckets.find((b) => over <= b.max)!.amount += inv.amountDue;
    }
  }

  const failures = await db.select({ resolution: paymentFailures.resolution, resolvedAt: paymentFailures.resolvedAt }).from(paymentFailures);
  const resolved = failures.filter((f) => f.resolvedAt);
  const stripeAuto = resolved.filter((f) => f.resolution === "stripe_auto").length;
  const ourFlow = resolved.filter((f) => f.resolution === "our_flow").length;

  const recent = await db
    .select({ ev: dunningEvents, inv: invoices, cust: customers })
    .from(dunningEvents)
    .innerJoin(invoices, eq(invoices.id, dunningEvents.invoiceId))
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .orderBy(desc(dunningEvents.createdAt))
    .limit(6);

  const [{ count: outboxCount } = { count: 0 }] = await db.select({ count: sql<number>`cast(count(*) as int)` }).from(emailOutbox);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t("ov.title")}</h1>
          <p className="text-sm text-gray-500">{t("ov.sub")}</p>
        </div>
        <div className="flex gap-2">
          <form action={runReconcileAction}><Button variant="outline" size="sm" type="submit">{t("ov.syncNow")}</Button></form>
          <form action={runDunningNowAction}><Button size="sm" type="submit">{t("ov.runCycle")}</Button></form>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label={t("ov.statOutstanding")} value={formatUsd(outstanding)} sub={t("ov.statOutstandingSub")} />
        <StatCard label={t("ov.statOverdue")} value={formatUsd(overdue)} tone="text-red-600" sub={t("ov.statOverdueSub")} />
        <StatCard label={t("ov.statAuto")} value={String(stripeAuto)} sub={t("ov.statAutoSub")} />
        <StatCard label={t("ov.statOurs")} value={String(ourFlow)} tone="text-emerald-600" sub={t("ov.statOursSub")} />
      </div>

      <Card>
        <CardHeader><CardTitle>{t("ov.agingTitle")}</CardTitle></CardHeader>
        <CardContent><AgingChart data={buckets} tooltipLabel={t("ov.agingTooltip")} /></CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>{t("ov.recentTitle")}</CardTitle>
            <Link href="/dashboard/approvals" className="text-xs font-medium text-indigo-600 hover:underline">{t("ov.viewQueue")}</Link>
          </CardHeader>
          <CardContent>
            <Table>
              <thead><tr><Th>{t("ov.thCustomer")}</Th><Th>{t("ov.thStatus")}</Th><Th className="text-right">{t("ov.thInvoice")}</Th></tr></thead>
              <tbody>
                {recent.map((r) => (
                  <tr key={r.ev.id}>
                    <Td>{r.cust.name}</Td>
                    <Td><Badge variant={STATUS_VARIANT[r.ev.status] ?? "muted"}>{t(`status.${r.ev.status}` as DictKey)}</Badge></Td>
                    <Td className="text-right text-gray-500">{formatUsd(r.inv.amountDue)}</Td>
                  </tr>
                ))}
                {recent.length === 0 && <tr><Td colSpan={3} className="text-gray-400">{t("ov.recentEmpty")}</Td></tr>}
              </tbody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("ov.devTitle")}</CardTitle>
            <p className="text-xs text-gray-500">{t("ov.devSub")}</p>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <form action={simulateEventAction}><input type="hidden" name="kind" value="payment_failed" /><Button variant="outline" size="sm" type="submit">{t("ov.simFail")}</Button></form>
            <form action={simulateEventAction}><input type="hidden" name="kind" value="invoice_paid" /><Button variant="outline" size="sm" type="submit">{t("ov.simPaid")}</Button></form>
            <form action={simulateRecoveryAction}><Button variant="success" size="sm" type="submit">{t("ov.simRecovery")}</Button></form>
            <p className="w-full pt-2 text-xs text-gray-400">
              {t("ov.outboxCount", { count: outboxCount })}{" "}
              <Link className="text-indigo-600 hover:underline" href="/dashboard/outbox">{t("ov.outboxOpen")}</Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
