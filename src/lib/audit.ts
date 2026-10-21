import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { DEMO_ORG_ID } from "@/db/seed";
import { invoices, paymentFailures, auditReports, orgs } from "@/db/schema";
import { daysBetween } from "@/lib/utils";

export interface HealthSummary {
  windowDays: number;
  invoiceCount: number;
  outstandingTotalCents: number;
  overdueTotalCents: number;
  aging: { label: string; totalCents: number; count: number }[];
  failureCount: number;
  failureTotalCents: number;
  resolvedCount: number;
  stripeAutoCount: number;
  ourFlowCount: number;
  stripeAutoRatio: number;
}

export async function computeHealthSummary(orgId: string, windowDays = 90): Promise<HealthSummary> {
  const cutoff = new Date(Date.now() - windowDays * 86_400_000);
  const [conn] = await db.execute(
    sql`select id from stripe_connections where org_id = ${orgId} and status = 'active' limit 1`
  ).then((r) => r.rows as { id: string }[]);

  if (!conn) {
    return {
      windowDays,
      invoiceCount: 0,
      outstandingTotalCents: 0,
      overdueTotalCents: 0,
      aging: [
        { label: "0–30 days", totalCents: 0, count: 0 },
        { label: "31–60 days", totalCents: 0, count: 0 },
        { label: "61+ days", totalCents: 0, count: 0 },
      ],
      failureCount: 0,
      failureTotalCents: 0,
      resolvedCount: 0,
      stripeAutoCount: 0,
      ourFlowCount: 0,
      stripeAutoRatio: 0,
    };
  }

  const invRows = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.connectionId, conn.id), gte(invoices.createdAtStripe, cutoff)));

  let outstanding = 0, overdue = 0;
  const buckets = [
    { label: "0–30 days", max: 30, totalCents: 0, count: 0 },
    { label: "31–60 days", max: 60, totalCents: 0, count: 0 },
    { label: "61+ days", max: Infinity, totalCents: 0, count: 0 },
  ];
  for (const inv of invRows) {
    if (inv.status !== "open") continue;
    outstanding += inv.amountDue;
    const over = daysBetween(new Date(), inv.dueDate);
    if (over > 0) {
      overdue += inv.amountDue;
      const b = buckets.find((b) => over <= b.max)!;
      b.totalCents += inv.amountDue;
      b.count++;
    }
  }

  const failureRows = await db
    .select({ resolvedAt: paymentFailures.resolvedAt, resolution: paymentFailures.resolution, invoiceId: paymentFailures.invoiceId })
    .from(paymentFailures)
    .innerJoin(invoices, eq(invoices.id, paymentFailures.invoiceId))
    .where(and(eq(invoices.connectionId, conn?.id ?? ""), gte(invoices.createdAtStripe, cutoff)));
  const resolved = failureRows.filter((f) => f.resolvedAt);
  const stripeAuto = resolved.filter((f) => f.resolution === "stripe_auto").length;
  const ourFlow = resolved.filter((f) => f.resolution === "our_flow").length;

  return {
    windowDays,
    invoiceCount: invRows.length,
    outstandingTotalCents: outstanding,
    overdueTotalCents: overdue,
    aging: buckets,
    failureCount: failureRows.length,
    failureTotalCents: 0, // amount-level failure total requires charge data; reported as event count below
    resolvedCount: resolved.length,
    stripeAutoCount: stripeAuto,
    ourFlowCount: ourFlow,
    stripeAutoRatio: resolved.length > 0 ? stripeAuto / resolved.length : 0,
  };
}

export async function runHealthCheck(orgId: string, windowDays = 90): Promise<string> {
  const summary = await computeHealthSummary(orgId, windowDays);
  const token = crypto.randomUUID().replace(/-/g, "");
  await db.insert(auditReports).values({ token, orgId, summaryJson: summary as unknown as Record<string, unknown> });
  return token;
}

export async function getDemoOrg() {
  const [org] = await db.select().from(orgs).where(eq(orgs.id, DEMO_ORG_ID)).limit(1);
  return org ?? null;
}
