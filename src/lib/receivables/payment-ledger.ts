import { and, eq, gte, inArray, lt, ne, sql } from "drizzle-orm";
import type { DbExecutor } from "@/db/executor";
import { callOutcomes, dunningEvents, emailDeliveries, externalPayments, orgs, paymentFacts, recoveryAttributions, stripeConnections } from "@/db/schema";
import { RETENTION_DAYS } from "@/lib/retention";

export const PAYMENT_LEDGER_RULE_VERSION = 1;
const WINDOW_DAYS = 14;
type Scope = Pick<typeof paymentFacts.$inferInsert, "orgId" | "connectionId" | "invoiceId" | "currency">;
type Row = typeof paymentFacts.$inferSelect;
export type StripePaymentFact = {
  sourceId: string;
  kind: "stripe_payment" | "stripe_external" | "unknown_payment" | "credit_note" | "overpayment" | "refund";
  amount: number;
  occurredAt: Date;
  fundingId?: string | null;
  fundingAmount?: number | null;
};

function sameEvidence(left: Record<string, unknown>, right: Record<string, unknown>) {
  return Object.keys(right).length === Object.keys(left).length
    && Object.keys(right).every((key) => JSON.stringify(left[key]) === JSON.stringify(right[key]));
}

async function attribute(tx: DbExecutor, fact: Row, complete: boolean) {
  const start = new Date(fact.occurredAt.getTime() - WINDOW_DAYS * 86_400_000);
  const [scope] = await tx.select({ orgCreatedAt: orgs.createdAt, connectionCreatedAt: stripeConnections.createdAt }).from(orgs)
    .innerJoin(stripeConnections, eq(stripeConnections.orgId, orgs.id))
    .where(and(eq(orgs.id, fact.orgId), eq(stripeConnections.id, fact.connectionId)));
  const touchpointWindowComplete = !!scope && scope.orgCreatedAt <= start && scope.connectionCreatedAt <= start
    && start.getTime() >= Date.now() - RETENTION_DAYS.emailDeliveries * 86_400_000;
  const contains = (value: typeof emailDeliveries.deliveredAt | typeof emailDeliveries.sentAt | typeof emailDeliveries.acceptedAt) =>
    and(gte(value, start), lt(value, fact.occurredAt));
  const emails = await tx.select({
    id: emailDeliveries.id, ruleId: dunningEvents.ruleId, status: emailDeliveries.status, sentAt: emailDeliveries.sentAt,
    acceptedAt: emailDeliveries.acceptedAt, deliveredAt: emailDeliveries.deliveredAt,
  }).from(emailDeliveries).innerJoin(dunningEvents, eq(dunningEvents.id, emailDeliveries.eventId))
    .where(and(eq(dunningEvents.invoiceId, fact.invoiceId), eq(emailDeliveries.orgId, fact.orgId),
      sql`(${contains(emailDeliveries.deliveredAt)} or ${contains(emailDeliveries.acceptedAt)}
        or (${emailDeliveries.status} = 'manual_sent' and ${contains(emailDeliveries.sentAt)}))`))
    .orderBy(emailDeliveries.id);
  const calls = await tx.select({ id: callOutcomes.id, at: callOutcomes.createdAt }).from(callOutcomes)
    .where(and(eq(callOutcomes.invoiceId, fact.invoiceId), gte(callOutcomes.createdAt, start),
      lt(callOutcomes.createdAt, fact.occurredAt), inArray(callOutcomes.outcome, ["connected", "promised"])))
    .orderBy(callOutcomes.id);
  const manual = emails.filter(({ status }) => status === "manual_sent").map(({ id }) => id);
  const oweline = emails.filter(({ status }) => status !== "manual_sent").map(({ id }) => id);
  const phones = calls.map(({ id }) => id);
  const before = (value: Date | null): value is Date => value !== null && value >= start && value < fact.occurredAt;
  const touchpoints = [
    ...emails.flatMap((email) => {
      const manual = email.status === "manual_sent";
      const delivered = !manual && before(email.deliveredAt);
      const at = manual ? email.sentAt : delivered ? email.deliveredAt : email.acceptedAt;
      return before(at) ? [{ id: email.id, ruleId: email.ruleId, at: at.toISOString(),
        kind: manual ? "manual_email" : delivered ? "delivered" : "accepted" }] : [];
    }),
    ...calls.map(({ id, at }) => ({ id, ruleId: null, at: at.toISOString(), kind: "phone" })),
  ].sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
  const observed = oweline.length > 0 || manual.length > 0 || phones.length > 0;
  const adjustment = ["credit_note", "overpayment", "refund"].includes(fact.kind);
  const attributionClass = !fact.active || adjustment || fact.kind === "unknown_payment" ? "unattributed"
    : fact.externalPaymentId ? "external_payment_verified"
    : oweline.length ? "oweline_followup_associated"
    : manual.length || phones.length ? "manual_followup_logged"
    : complete && touchpointWindowComplete && fact.kind === "stripe_payment" ? "stripe_collected_without_oweline_touchpoint" : "unattributed";
  const confidence = !fact.active || adjustment || fact.kind === "unknown_payment" ? "unknown"
    : fact.kind === "external_verified" ? "medium"
    : complete && touchpointWindowComplete ? "high" : observed || fact.externalPaymentId ? "medium" : "unknown";
  const evidence = {
    touchpointWindowDays: WINDOW_DAYS, owelineDeliveryIds: oweline, manualDeliveryIds: manual,
    callOutcomeIds: phones, externalPaymentId: fact.externalPaymentId,
    ruleIds: [...new Set(touchpoints.flatMap(({ ruleId }) => ruleId ? [ruleId] : []))], touchpoints,
    sourceId: fact.sourceId, kind: fact.kind, amount: fact.amount, currency: fact.currency,
    occurredAt: fact.occurredAt.toISOString(), active: fact.active, fundingId: fact.fundingId,
    paymentEvidenceComplete: complete,
    touchpointWindowComplete,
  };
  const [previous] = await tx.select().from(recoveryAttributions)
    .where(and(eq(recoveryAttributions.paymentFactId, fact.id), eq(recoveryAttributions.current, true)));
  if (previous?.ruleVersion === PAYMENT_LEDGER_RULE_VERSION && previous.attributionClass === attributionClass
    && previous.confidence === confidence && sameEvidence(previous.evidence, evidence)) return;
  if (previous) await tx.update(recoveryAttributions).set({ current: false }).where(eq(recoveryAttributions.id, previous.id));
  await tx.insert(recoveryAttributions).values({
    paymentFactId: fact.id, ruleVersion: PAYMENT_LEDGER_RULE_VERSION, revision: (previous?.revision ?? 0) + 1,
    attributionClass, confidence, evidence,
  });
}

/** Caller holds the invoice and connection row locks. Partial reads preserve previously confirmed facts. */
export async function recordPaymentFacts(tx: DbExecutor, scope: Scope, facts: StripePaymentFact[], complete: boolean): Promise<boolean> {
  const linked = await tx.select()
    .from(externalPayments).where(and(eq(externalPayments.orgId, scope.orgId), eq(externalPayments.invoiceId, scope.invoiceId),
      eq(externalPayments.connectionId, scope.connectionId), eq(externalPayments.currency, scope.currency), eq(externalPayments.status, "verified")));
  const prior = await tx.select().from(paymentFacts)
    .where(and(eq(paymentFacts.connectionId, scope.connectionId), eq(paymentFacts.invoiceId, scope.invoiceId), ne(paymentFacts.kind, "external_verified")));
  const incoming = new Map(facts.map((fact) => [fact.sourceId, fact]));
  let valid = incoming.size === facts.length;
  const funding = new Map<string, number>();
  for (const fact of facts) {
    if (fact.fundingId && ["stripe_payment", "stripe_external", "unknown_payment"].includes(fact.kind)) {
      funding.set(fact.fundingId, (funding.get(fact.fundingId) ?? 0) + fact.amount);
    }
  }
  for (const fact of facts) {
    if (!fact.sourceId || !Number.isInteger(fact.amount) || fact.amount <= 0 || fact.amount > 2_147_483_647
      || !Number.isFinite(fact.occurredAt.getTime())) { valid = false; continue; }
    let active = true;
    if (fact.fundingId && fact.fundingAmount != null && funding.has(fact.fundingId)) {
      const allocations = await tx.select({ amount: paymentFacts.amount })
        .from(paymentFacts).where(and(eq(paymentFacts.connectionId, scope.connectionId), eq(paymentFacts.fundingId, fact.fundingId),
          ne(paymentFacts.invoiceId, scope.invoiceId), eq(paymentFacts.active, true),
          inArray(paymentFacts.kind, ["stripe_payment", "stripe_external", "unknown_payment"])));
      active = (funding.get(fact.fundingId) ?? 0) + allocations.reduce((sum, row) => sum + row.amount, 0) <= fact.fundingAmount;
      if (!active) valid = false;
    }
    const externalPaymentId = linked.find(({ stripeInvoicePaymentId }) => stripeInvoicePaymentId === fact.sourceId)?.id ?? null;
    const fields = { ...fact, fundingId: fact.fundingId ?? null, fundingAmount: fact.fundingAmount ?? null, externalPaymentId, active };
    const [row] = await tx.insert(paymentFacts).values({ ...scope, ...fields }).onConflictDoUpdate({
      target: [paymentFacts.connectionId, paymentFacts.sourceId],
      set: fields,
      setWhere: and(eq(paymentFacts.invoiceId, scope.invoiceId), eq(paymentFacts.orgId, scope.orgId), eq(paymentFacts.currency, scope.currency)),
    }).returning();
    if (!row) { valid = false; continue; }
    await attribute(tx, row, complete && active && fact.kind !== "unknown_payment");
  }
  if (complete && valid) {
    for (const old of prior.filter((row) => row.active && !incoming.has(row.sourceId))) {
      const [row] = await tx.update(paymentFacts).set({ active: false }).where(eq(paymentFacts.id, old.id)).returning();
      await attribute(tx, row, false);
    }
  }
  for (const external of linked) {
    if (external.stripeInvoicePaymentId && !incoming.has(external.stripeInvoicePaymentId)) valid = false;
    await recordExternalPaymentFact(tx, external, { updateLinkedAttribution: false });
  }
  return complete && valid;
}

/** A verified external receipt stays independently identifiable until paired with the Stripe fact. */
export async function recordExternalPaymentFact(tx: DbExecutor, external: typeof externalPayments.$inferSelect, options?: { updateLinkedAttribution: boolean }) {
  const { id, orgId, connectionId, invoiceId, currency, amount } = external;
  const clock = await tx.execute<{ utc: string }>(sql`
    select to_char(${external.paidOn}::date::timestamp at time zone coalesce(zone.name, 'UTC')
      at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as utc
    from orgs o left join pg_timezone_names zone on zone.name = o.timezone where o.id = ${orgId}
  `);
  const utc = (Array.isArray(clock) ? clock : clock.rows)[0].utc;
  const occurredAt = new Date(utc);
  const sourceId = `external:${id}`;
  const active = external.status === "verified" && !external.stripeInvoicePaymentId;
  const values = { orgId, connectionId, invoiceId, currency, amount, sourceId, occurredAt, externalPaymentId: id, active };
  const [row] = await tx.insert(paymentFacts).values({ ...values, kind: "external_verified" }).onConflictDoUpdate({
    target: [paymentFacts.connectionId, paymentFacts.sourceId], set: { active },
  }).returning();
  await attribute(tx, row, false);
  if (external.stripeInvoicePaymentId && options?.updateLinkedAttribution !== false) {
    const [linked] = await tx.update(paymentFacts).set({ externalPaymentId: external.status === "verified" ? id : null })
      .where(and(eq(paymentFacts.connectionId, connectionId), eq(paymentFacts.invoiceId, invoiceId),
        eq(paymentFacts.sourceId, external.stripeInvoicePaymentId))).returning();
    if (linked) {
      const [previous] = await tx.select().from(recoveryAttributions)
        .where(and(eq(recoveryAttributions.paymentFactId, linked.id), eq(recoveryAttributions.current, true)));
      await attribute(tx, linked, previous?.evidence.paymentEvidenceComplete === true);
    }
  }
}
