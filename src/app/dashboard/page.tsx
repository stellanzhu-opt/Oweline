import Link from "next/link";
import { redirect } from "next/navigation";
import { Wallet, AlertTriangle, Zap, TrendingUp } from "lucide-react";
import { getReadyDb, db } from "@/db";
import { invoices, customers, paymentFailures, dunningEvents, dunningRules, emailOutbox } from "@/db/schema";
import { eq, and, inArray, sql, desc } from "drizzle-orm";
import { daysBetween, formatUsd } from "@/lib/utils";
import { getSessionOrg, getOrgConnectionIds } from "@/lib/org";
import { runReconcileAction, simulateEventAction, runDunningNowAction, simulateRecoveryAction, callOutcomeAction } from "@/app/actions";
import { Card, CardContent, CardHeader, CardTitle, StatCard, Button, Badge, Table, Th, Td, PageHeader, Input, Select } from "@/components/ui";
import { AgingChart } from "@/components/aging-chart";
import { getLang, createT, type DictKey } from "@/i18n";

export const dynamic = "force-dynamic";

const STATUS_VARIANT: Record<string, "success" | "warning" | "muted"> = {
  sent: "success",
  awaiting_approval: "warning",
};

export default async function OverviewPage() {
  await getReadyDb();
  const so = await getSessionOrg();
  if (!so) redirect("/login");
  const { org } = so;
  const connIds = await getOrgConnectionIds(org.id);
  const lang = await getLang();
  const t = createT(lang);

  const allInv = await db
    .select({ inv: invoices, cust: customers })
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .where(inArray(invoices.connectionId, connIds));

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

  const failures = await db
    .select({ resolution: paymentFailures.resolution, resolvedAt: paymentFailures.resolvedAt })
    .from(paymentFailures)
    .where(inArray(paymentFailures.connectionId, connIds));
  const resolved = failures.filter((f) => f.resolvedAt);
  const stripeAuto = resolved.filter((f) => f.resolution === "stripe_auto").length;
  const ourFlow = resolved.filter((f) => f.resolution === "our_flow").length;
  const resolvedTotal = stripeAuto + ourFlow;
  const autoPct = resolvedTotal > 0 ? Math.round((stripeAuto / resolvedTotal) * 100) : 0;

  const recent = await db
    .select({ ev: dunningEvents, inv: invoices, cust: customers })
    .from(dunningEvents)
    .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
    .innerJoin(invoices, eq(invoices.id, dunningEvents.invoiceId))
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .where(eq(dunningRules.orgId, org.id))
    .orderBy(desc(dunningEvents.createdAt))
    .limit(6);

  const [{ count: outboxCount } = { count: 0 }] = await db.select({ count: sql<number>`cast(count(*) as int)` }).from(emailOutbox).where(eq(emailOutbox.orgId, org.id));

  // Call list (#13): open invoices 30+ days overdue whose final-notice email already
  // went out — more emails add nothing; evidence says a phone call works better.
  const finalSentInvIds = await db
    .select({ invoiceId: dunningEvents.invoiceId })
    .from(dunningEvents)
    .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
    .where(and(eq(dunningRules.orgId, org.id), eq(dunningRules.tone, "final"), eq(dunningEvents.status, "sent")));
  const finalIds = new Set(finalSentInvIds.map((r) => r.invoiceId));
  const callList = (await db
    .select({ inv: invoices, cust: customers })
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .where(and(eq(invoices.status, "open"), inArray(invoices.connectionId, connIds))))
    .filter((r) => finalIds.has(r.inv.id) && daysBetween(new Date(), r.inv.dueDate) >= 30)
    .slice(0, 5);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("ov.title")}
        sub={t("ov.sub")}
        actions={
          <>
            <form action={runReconcileAction}><Button variant="outline" size="sm" type="submit">{t("ov.syncNow")}</Button></form>
            <form action={runDunningNowAction}><Button size="sm" type="submit">{t("ov.runCycle")}</Button></form>
          </>
        }
      />

      {/* Row 1: KPI cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label={t("ov.statOutstanding")} value={formatUsd(outstanding)} sub={t("ov.statOutstandingSub")} icon={<Wallet />} />
        <StatCard label={t("ov.statOverdue")} value={formatUsd(overdue)} tone="text-destructive" sub={t("ov.statOverdueSub")} icon={<AlertTriangle />} />
        <StatCard label={t("ov.statAuto")} value={String(stripeAuto)} sub={t("ov.statAutoSub")} icon={<Zap />} />
        <StatCard label={t("ov.statOurs")} value={String(ourFlow)} tone="text-success" sub={t("ov.statOursSub")} icon={<TrendingUp />} />
      </div>

      {/* Row 2: aging chart (2/3) + recovery attribution (1/3) */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>{t("ov.agingTitle")}</CardTitle></CardHeader>
          <CardContent><AgingChart data={buckets} tooltipLabel={t("ov.agingTooltip")} /></CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>{t("ov.attrTitle")}</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {resolvedTotal > 0 ? (
              <>
                <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted">
                  <div className="bg-chart-1" style={{ width: `${autoPct}%` }} />
                  <div className="bg-success" style={{ width: `${100 - autoPct}%` }} />
                </div>
                <div className="space-y-2.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-muted-foreground"><span className="size-2 rounded-full bg-chart-1" />{t("ov.attrAuto")}</span>
                    <span className="font-semibold text-foreground">{stripeAuto}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-muted-foreground"><span className="size-2 rounded-full bg-success" />{t("ov.attrOurs")}</span>
                    <span className="font-semibold text-foreground">{ourFlow}</span>
                  </div>
                </div>
                <p className="border-t border-border/60 pt-3 text-xs text-muted-foreground">{t("ov.attrResolved", { count: resolvedTotal })}</p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">{t("ov.attrNone")}</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 3.5: call list */}
      {callList.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t("ov.callTitle")}</CardTitle>
            <p className="text-sm text-muted-foreground">{t("ov.callSub")}</p>
          </CardHeader>
          <CardContent>
            <Table>
              <thead><tr><Th>Customer</Th><Th>Amount</Th><Th>Days overdue</Th><Th>{t("ov.callThEmail")}</Th><Th className="text-right">{t("ov.callLog")}</Th></tr></thead>
              <tbody>
                {callList.map(({ inv, cust }) => (
                  <tr key={inv.id}>
                    <Td>{cust.name ?? cust.email}</Td>
                    <Td>{formatUsd(inv.amountDue)}</Td>
                    <Td>{daysBetween(new Date(), inv.dueDate)}d</Td>
                    <Td>{cust.email}</Td>
                    <Td>
                      <details>
                        <summary className="cursor-pointer text-right text-xs font-medium text-primary hover:underline">{t("ov.callLog")}</summary>
                        <form action={callOutcomeAction} className="mt-2 grid w-72 gap-2 rounded-lg border border-border bg-muted/50 p-3 text-left">
                          <input type="hidden" name="invoiceId" value={inv.id} />
                          <Select name="outcome" defaultValue="promised" className="h-8 text-xs">
                            <option value="connected">{t("ov.callConnected")}</option>
                            <option value="promised">{t("ov.callPromised")}</option>
                            <option value="no_answer">{t("ov.callNoAnswer")}</option>
                          </Select>
                          <Input type="date" name="promisedDate" className="h-8 text-xs" />
                          <Input name="note" placeholder={t("ov.callNote")} className="h-8 text-xs" />
                          <Button type="submit" size="sm" variant="outline">{t("ov.callSave")}</Button>
                        </form>
                      </details>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Row 3: recent activity (2/3) + developer controls (1/3) */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>{t("ov.recentTitle")}</CardTitle>
            <Link href="/dashboard/approvals" className="text-xs font-medium text-primary hover:underline">{t("ov.viewQueue")}</Link>
          </CardHeader>
          <CardContent>
            <Table>
              <thead><tr><Th>{t("ov.thCustomer")}</Th><Th>{t("ov.thStatus")}</Th><Th className="text-right">{t("ov.thInvoice")}</Th></tr></thead>
              <tbody>
                {recent.map((r) => (
                  <tr key={r.ev.id}>
                    <Td>{r.cust.name}</Td>
                    <Td><Badge variant={STATUS_VARIANT[r.ev.status] ?? "muted"}>{t(`status.${r.ev.status}` as DictKey)}</Badge></Td>
                    <Td className="text-right text-muted-foreground">{formatUsd(r.inv.amountDue)}</Td>
                  </tr>
                ))}
                {recent.length === 0 && <tr><Td colSpan={3} className="text-muted-foreground">{t("ov.recentEmpty")}</Td></tr>}
              </tbody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("ov.devTitle")}</CardTitle>
            <p className="text-xs text-muted-foreground">{t("ov.devSub")}</p>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <form action={simulateEventAction}><input type="hidden" name="kind" value="payment_failed" /><Button variant="outline" size="sm" type="submit">{t("ov.simFail")}</Button></form>
            <form action={simulateEventAction}><input type="hidden" name="kind" value="invoice_paid" /><Button variant="outline" size="sm" type="submit">{t("ov.simPaid")}</Button></form>
            <form action={simulateRecoveryAction}><Button variant="success" size="sm" type="submit">{t("ov.simRecovery")}</Button></form>
            <p className="w-full border-t border-border/60 pt-3 text-xs text-muted-foreground">
              {t("ov.outboxCount", { count: outboxCount })}{" "}
              <Link className="font-medium text-primary hover:underline" href="/dashboard/outbox">{t("ov.outboxOpen")}</Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}



