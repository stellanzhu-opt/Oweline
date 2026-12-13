import { and, eq, exists, gte, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { dunningRules, invoices, paymentFacts, paymentLedgerCoverage, recoveryAttributions, stripeConnections, stripeEvents } from "@/db/schema";
import { recoveryCredentialFingerprint } from "@/lib/stripe/recovery-links";

const MAX_COVERAGE_AGE_MS = 48 * 60 * 60 * 1000;

export function recoveryReportEnabled(orgId: string) {
  const list = process.env.RECEIVABLES_LEDGER_READ_ORGS?.split(",").map((id) => id.trim());
  return Boolean(list?.includes("*") || list?.includes(orgId));
}

export function closedUtcDay(now: Date) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export async function getRecoverySummary(orgId: string, start: Date, end: Date, now = new Date()) {
  if (!recoveryReportEnabled(orgId)) return null;
  return db.transaction(async (tx) => {
  const connections = await tx.select({ connection: stripeConnections, coverage: paymentLedgerCoverage })
    .from(stripeConnections)
    .leftJoin(paymentLedgerCoverage, and(eq(paymentLedgerCoverage.connectionId, stripeConnections.id), eq(paymentLedgerCoverage.orgId, orgId)))
    .where(and(eq(stripeConnections.orgId, orgId), sql`(${stripeConnections.status} = 'active' or ${exists(
      tx.select({ id: invoices.id }).from(invoices).where(eq(invoices.connectionId, stripeConnections.id)),
    )})`));
  const pending = await tx.select({ id: stripeEvents.id }).from(stripeEvents)
    .innerJoin(stripeConnections, and(eq(stripeConnections.id, stripeEvents.connectionId), eq(stripeConnections.orgId, orgId)))
    .where(and(isNull(stripeEvents.processedAt), sql`coalesce(${stripeEvents.eventCreatedAt}, ${stripeEvents.receivedAt}) < ${end.toISOString()}::timestamptz`)).limit(1);
  const complete = start < end && end <= now && !pending.length && connections.length > 0 && connections.every(({ connection, coverage }) =>
    connection.status === "active" && coverage?.lastCompleteAt
    && now.getTime() - coverage.lastCompleteAt.getTime() <= MAX_COVERAGE_AGE_MS
    && coverage.coveredThrough && coverage.coveredThrough >= end && !coverage.failureCode
    && coverage.credentialsFingerprint === recoveryCredentialFingerprint(connection));
  const rows = await tx.select({
    currency: paymentFacts.currency,
    kind: paymentFacts.kind,
    attribution: recoveryAttributions.attributionClass,
    ruleVersion: recoveryAttributions.ruleVersion,
    amount: sql<string>`sum(${paymentFacts.amount})::text`,
    count: sql<number>`count(*)::int`,
  }).from(paymentFacts)
    .innerJoin(stripeConnections, and(eq(stripeConnections.id, paymentFacts.connectionId), eq(stripeConnections.orgId, orgId)))
    .innerJoin(invoices, and(eq(invoices.id, paymentFacts.invoiceId), eq(invoices.connectionId, stripeConnections.id)))
    .leftJoin(recoveryAttributions, and(eq(recoveryAttributions.paymentFactId, paymentFacts.id), eq(recoveryAttributions.current, true)))
    .where(and(eq(paymentFacts.orgId, orgId), eq(paymentFacts.active, true), gte(paymentFacts.occurredAt, start), lt(paymentFacts.occurredAt, end)))
    .groupBy(paymentFacts.currency, paymentFacts.kind, recoveryAttributions.attributionClass, recoveryAttributions.ruleVersion);
  const gaps = await tx.select({
    currency: invoices.currency,
    difference: sql<string>`sum(abs(${invoices.amountPaid}::bigint - coalesce((select sum(${paymentFacts.amount}) from ${paymentFacts}
      where ${paymentFacts.invoiceId} = ${invoices.id} and ${paymentFacts.orgId} = ${orgId} and ${paymentFacts.active}
      and ${paymentFacts.kind} in ('stripe_payment', 'stripe_external', 'unknown_payment')), 0)))::text`,
  }).from(invoices).innerJoin(stripeConnections, eq(stripeConnections.id, invoices.connectionId))
    .where(eq(stripeConnections.orgId, orgId)).groupBy(invoices.currency);
  type CurrencySummary = { currency: string; stripe: number; external: number; oweline: number; manual: number;
    noTouch: number; refunds: number; credits: number; overpaid: number; gap: number; unknown: number; entries: number };
  const byCurrency = new Map<string, CurrencySummary>();
  function bucket(currency: string) {
    if (!byCurrency.has(currency)) byCurrency.set(currency, { currency, stripe: 0, external: 0, oweline: 0,
      manual: 0, noTouch: 0, refunds: 0, credits: 0, overpaid: 0, gap: 0, unknown: 0, entries: 0 });
    return byCurrency.get(currency)!;
  }
  for (const row of rows) {
    const totals = bucket(row.currency);
    const amount = Number(row.amount);
    totals.entries += row.count;
    if (row.kind === "refund") totals.refunds += Math.abs(amount);
    else if (row.kind === "credit_note") totals.credits += Math.abs(amount);
    else if (row.kind === "overpayment") totals.overpaid += Math.abs(amount);
    else if (row.kind === "unknown_payment") totals.unknown += amount;
    else if (row.kind === "external_verified" || row.kind === "stripe_external") totals.external += amount;
    else if (row.kind === "stripe_payment") totals.stripe += amount;
    if (row.kind === "stripe_payment") {
      if (row.attribution === "oweline_followup_associated") totals.oweline += amount;
      if (row.attribution === "manual_followup_logged") totals.manual += amount;
      if (row.attribution === "stripe_collected_without_oweline_touchpoint") totals.noTouch += amount;
    }
  }
  for (const row of gaps) bucket(row.currency).gap = Number(row.difference);
  const currencies = [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency));
  const ruleVersions = [...new Set(rows.flatMap(({ ruleVersion }) => ruleVersion === null ? [] : [ruleVersion]))].sort((a, b) => a - b);
  const balanced = currencies.every((row) => row.gap === 0 && row.unknown === 0);
  return { basis: complete && balanced ? "ledger" as const : "legacy" as const, complete: Boolean(complete), balanced,
    from: start.toISOString(), to: end.toISOString(), currencies, ruleVersions };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

export type RecoverySummary = NonNullable<Awaited<ReturnType<typeof getRecoverySummary>>>;

export function getRecentRecoverySummary(orgId: string, days = 30, now = new Date()) {
  const end = closedUtcDay(now);
  return getRecoverySummary(orgId, new Date(end.getTime() - days * 86_400_000), end, now);
}

export async function getInvoiceRecoveryEvidence(orgId: string, invoiceId: string) {
  if (!recoveryReportEnabled(orgId)) return [];
  return db.select({ id: paymentFacts.id, kind: paymentFacts.kind, amount: paymentFacts.amount,
    currency: paymentFacts.currency, at: paymentFacts.occurredAt, attribution: recoveryAttributions.attributionClass,
    confidence: recoveryAttributions.confidence, ruleVersion: recoveryAttributions.ruleVersion,
  }).from(paymentFacts)
    .innerJoin(stripeConnections, and(eq(stripeConnections.id, paymentFacts.connectionId), eq(stripeConnections.orgId, orgId)))
    .leftJoin(recoveryAttributions, and(eq(recoveryAttributions.paymentFactId, paymentFacts.id), eq(recoveryAttributions.current, true)))
    .where(and(eq(paymentFacts.orgId, orgId), eq(paymentFacts.invoiceId, invoiceId), eq(paymentFacts.active, true)))
    .orderBy(paymentFacts.occurredAt, paymentFacts.id).limit(100);
}

export function getRecoveryByCategory(orgId: string, summary: RecoverySummary) {
  return db.select({ category: dunningRules.category, currency: paymentFacts.currency,
    amount: sql<string>`sum(${paymentFacts.amount})::text`,
  }).from(paymentFacts)
    .innerJoin(stripeConnections, and(eq(stripeConnections.id, paymentFacts.connectionId), eq(stripeConnections.orgId, orgId)))
    .innerJoin(recoveryAttributions, and(eq(recoveryAttributions.paymentFactId, paymentFacts.id), eq(recoveryAttributions.current, true)))
    .innerJoin(dunningRules, and(eq(dunningRules.orgId, orgId), sql`${dunningRules.id}::text = ${recoveryAttributions.evidence}->'ruleIds'->>0`))
    .where(and(eq(paymentFacts.orgId, orgId), eq(paymentFacts.active, true), eq(paymentFacts.kind, "stripe_payment"),
      eq(recoveryAttributions.attributionClass, "oweline_followup_associated"),
      gte(paymentFacts.occurredAt, new Date(summary.from)), lt(paymentFacts.occurredAt, new Date(summary.to))))
    .groupBy(dunningRules.category, paymentFacts.currency);
}
