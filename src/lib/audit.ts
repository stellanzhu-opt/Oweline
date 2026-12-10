import { and, eq, gte, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { DEMO_ORG_ID } from "@/db/seed";
import { invoices, paymentFailures, auditReports, orgs, stripeConnections } from "@/db/schema";
import { daysBetween } from "@/lib/utils";
import { getRecentRecoverySummary, type RecoverySummary } from "@/lib/reports/recovery-summary";

export const AUDIT_REPORT_TTL_DAYS = 30;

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
  expiresAt?: string;
  paymentEvidence?: RecoverySummary | null;
  balanceByCurrency?: { currency: string; outstanding: number; overdue: number }[];
}

export const DEMO_HEALTH_SUMMARY: HealthSummary = {
  windowDays: 90,
  invoiceCount: 32,
  outstandingTotalCents: 420000,
  overdueTotalCents: 275000,
  aging: [
    { label: "0–30 days", totalCents: 150000, count: 3 },
    { label: "31–60 days", totalCents: 90000, count: 2 },
    { label: "61+ days", totalCents: 35000, count: 1 },
  ],
  failureCount: 12,
  failureTotalCents: 460000,
  resolvedCount: 8,
  stripeAutoCount: 5,
  ourFlowCount: 3,
  stripeAutoRatio: 5 / 8,
};

export async function computeHealthSummary(orgId: string, windowDays = 90): Promise<HealthSummary> {
  const cutoff = new Date(Date.now() - windowDays * 86_400_000);
  const paymentEvidence = await getRecentRecoverySummary(orgId, windowDays);
  const connections = await db
    .select({ id: stripeConnections.id })
    .from(stripeConnections)
    .where(and(
      eq(stripeConnections.orgId, orgId),
      eq(stripeConnections.status, "active"),
      isNotNull(stripeConnections.stripeAccountId),
    ));

  if (connections.length === 0) {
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
  const connectionIds = connections.map((connection) => connection.id);

  const invRows = await db
    .select()
    .from(invoices)
    .where(and(inArray(invoices.connectionId, connectionIds), gte(invoices.createdAtStripe, cutoff)));

  let outstanding = 0;
  let overdue = 0;
  const balanceByCurrency = new Map<string, { currency: string; outstanding: number; overdue: number }>();
  const buckets = [
    { label: "0–30 days", max: 30, totalCents: 0, count: 0 },
    { label: "31–60 days", max: 60, totalCents: 0, count: 0 },
    { label: "61+ days", max: Infinity, totalCents: 0, count: 0 },
  ];
  for (const inv of invRows) {
    if (inv.status !== "open") continue;
    const balance = balanceByCurrency.get(inv.currency) ?? { currency: inv.currency, outstanding: 0, overdue: 0 };
    balance.outstanding += inv.amountRemaining;
    balanceByCurrency.set(inv.currency, balance);
    if (inv.currency === "usd") outstanding += inv.amountRemaining;
    const over = daysBetween(new Date(), inv.dueDate);
    if (over > 0) {
      balance.overdue += inv.amountRemaining;
      if (inv.currency !== "usd") continue;
      overdue += inv.amountRemaining;
      const bucket = buckets.find((candidate) => over <= candidate.max)!;
      bucket.totalCents += inv.amountRemaining;
      bucket.count++;
    }
  }

  const failureRows = await db
    .select({
      resolvedAt: paymentFailures.resolvedAt,
      resolution: paymentFailures.resolution,
      invoiceId: paymentFailures.invoiceId,
      amountDue: invoices.amountDue,
      currency: invoices.currency,
    })
    .from(paymentFailures)
    .innerJoin(invoices, eq(invoices.id, paymentFailures.invoiceId))
    .where(and(inArray(invoices.connectionId, connectionIds), gte(invoices.createdAtStripe, cutoff)));
  const resolved = failureRows.filter((failure) => failure.resolvedAt);
  const stripeAuto = resolved.filter((failure) => failure.resolution === "stripe_auto").length;
  const ourFlow = resolved.filter((failure) => failure.resolution === "our_flow").length;
  const failedInvoiceAmounts = new Map(failureRows.filter((failure) => failure.currency === "usd").map((failure) => [failure.invoiceId, failure.amountDue]));

  return {
    paymentEvidence,
    balanceByCurrency: [...balanceByCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
    windowDays,
    invoiceCount: invRows.length,
    outstandingTotalCents: outstanding,
    overdueTotalCents: overdue,
    aging: buckets,
    failureCount: failureRows.length,
    failureTotalCents: Array.from(failedInvoiceAmounts.values()).reduce((sum, amount) => sum + amount, 0),
    resolvedCount: resolved.length,
    stripeAutoCount: stripeAuto,
    ourFlowCount: ourFlow,
    stripeAutoRatio: resolved.length > 0 ? stripeAuto / resolved.length : 0,
  };
}

export async function purgeExpiredAuditReports(now = new Date()): Promise<number> {
  const rows = await db.select({ id: auditReports.id, summaryJson: auditReports.summaryJson, createdAt: auditReports.createdAt }).from(auditReports);
  const expired = rows.filter((report) => {
    const summary = report.summaryJson as unknown as HealthSummary;
    const expiresAt = summary.expiresAt ? new Date(summary.expiresAt) : new Date(report.createdAt.getTime() + AUDIT_REPORT_TTL_DAYS * 86_400_000);
    return expiresAt.getTime() <= now.getTime();
  });
  for (const report of expired) await db.delete(auditReports).where(eq(auditReports.id, report.id));
  return expired.length;
}

export async function createAuditReport(summary: HealthSummary, orgId: string | null): Promise<string> {
  const token = crypto.randomUUID().replace(/-/g, "");
  const expiresAt = new Date(Date.now() + AUDIT_REPORT_TTL_DAYS * 86_400_000).toISOString();
  await db.insert(auditReports).values({ token, orgId, summaryJson: { ...summary, expiresAt } });
  return token;
}

export async function runHealthCheck(orgId: string, windowDays = 90): Promise<string> {
  await purgeExpiredAuditReports();
  const summary = await computeHealthSummary(orgId, windowDays);
  return createAuditReport(summary, orgId);
}

export async function createAuditReportFromSummary(summary: HealthSummary): Promise<string> {
  await purgeExpiredAuditReports();
  return createAuditReport(summary, null);
}

export async function getAuditReport(token: string) {
  const [report] = await db.select().from(auditReports).where(eq(auditReports.token, token)).limit(1);
  if (!report) return null;
  const summary = report.summaryJson as unknown as HealthSummary;
  const expiresAt = summary.expiresAt ? new Date(summary.expiresAt) : new Date(report.createdAt.getTime() + AUDIT_REPORT_TTL_DAYS * 86_400_000);
  if (expiresAt.getTime() <= Date.now()) {
    await db.delete(auditReports).where(eq(auditReports.id, report.id));
    return null;
  }
  return { ...report, summary, expiresAt };
}

export async function getDemoOrg() {
  const [org] = await db.select().from(orgs).where(eq(orgs.id, DEMO_ORG_ID)).limit(1);
  return org ?? null;
}
