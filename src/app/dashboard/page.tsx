import Link from "next/link";
import { getReadyDb } from "@/db";
import { db } from "@/db";
import { invoices, customers, paymentFailures, dunningEvents, emailOutbox } from "@/db/schema";
import { eq, sql, desc, and } from "drizzle-orm";
import { daysBetween, formatUsd } from "@/lib/utils";
import { getDemoOrg } from "@/lib/audit";
import { runReconcileAction, simulateEventAction, runDunningNowAction, simulateRecoveryAction } from "@/app/actions";
import { Card, CardContent, CardHeader, CardTitle, StatCard, Button, Badge, Table, Th, Td } from "@/components/ui";
import { AgingChart } from "@/components/aging-chart";

export const dynamic = "force-dynamic";

export default async function OverviewPage() {
  await getReadyDb();
  const org = (await getDemoOrg())!;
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
          <h1 className="text-2xl font-bold tracking-tight">Overview</h1>
          <p className="text-sm text-gray-500">Cash you&apos;re waiting on, and what follow-up already got back.</p>
        </div>
        <div className="flex gap-2">
          <form action={runReconcileAction}><Button variant="outline" size="sm" type="submit">Sync now</Button></form>
          <form action={runDunningNowAction}><Button size="sm" type="submit">Run dunning cycle</Button></form>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Outstanding" value={formatUsd(outstanding)} sub="open invoices" />
        <StatCard label="Overdue" value={formatUsd(overdue)} tone="text-red-600" sub="past due date" />
        <StatCard label="Recovered · Stripe auto" value={String(stripeAuto)} sub="resolved failures" />
        <StatCard label="Recovered · our follow-up" value={String(ourFlow)} tone="text-emerald-600" sub="after dunning email" />
      </div>

      <Card>
        <CardHeader><CardTitle>Overdue aging</CardTitle></CardHeader>
        <CardContent><AgingChart data={buckets} /></CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Recent dunning activity</CardTitle>
            <Link href="/dashboard/approvals" className="text-xs font-medium text-indigo-600 hover:underline">View queue →</Link>
          </CardHeader>
          <CardContent>
            <Table>
              <thead><tr><Th>Customer</Th><Th>Status</Th><Th className="text-right">Invoice</Th></tr></thead>
              <tbody>
                {recent.map((r) => (
                  <tr key={r.ev.id}>
                    <Td>{r.cust.name}</Td>
                    <Td><Badge variant={r.ev.status === "sent" ? "success" : r.ev.status === "awaiting_approval" ? "warning" : "muted"}>{r.ev.status.replace("_", " ")}</Badge></Td>
                    <Td className="text-right text-gray-500">{formatUsd(r.inv.amountDue)}</Td>
                  </tr>
                ))}
                {recent.length === 0 && <tr><Td colSpan={3} className="text-gray-400">No dunning events yet — run the cycle.</Td></tr>}
              </tbody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Developer controls</CardTitle>
            <p className="text-xs text-gray-500">Mock mode: trigger the same webhook code path the live integration uses.</p>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <form action={simulateEventAction}><input type="hidden" name="kind" value="payment_failed" /><Button variant="outline" size="sm" type="submit">Simulate: payment failed</Button></form>
            <form action={simulateEventAction}><input type="hidden" name="kind" value="invoice_paid" /><Button variant="outline" size="sm" type="submit">Simulate: invoice paid</Button></form>
            <form action={simulateRecoveryAction}><Button variant="success" size="sm" type="submit">Simulate: recovery (attribution)</Button></form>
            <p className="w-full pt-2 text-xs text-gray-400">{outboxCount} emails in local outbox → <Link className="text-indigo-600 hover:underline" href="/dashboard/outbox">open</Link></p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}


