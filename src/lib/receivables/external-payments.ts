import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { externalPayments, invoices, orgs, receivableCaseEvents, receivablesProductEvents, stripeConnections } from "@/db/schema";
import { invalidateCaseReminders } from "@/lib/dunning/case-hold";
import { readExternalStripeEvidence } from "@/lib/stripe/external-payment-evidence";
import { recoveryCredentialFingerprint } from "@/lib/stripe/recovery-links";
import { recordExternalPaymentFact } from "./payment-ledger";

type ExternalPayment = typeof externalPayments.$inferSelect;
type ExistingChange = { id: string; version: number; reason?: string };
export type ExternalPaymentChange =
  | { type: "report"; amount: number; paidOn: string; method: string; reference?: string; note?: string; replacesId?: string }
  | (ExistingChange & { type: "start_review" | "verify" | "reject" | "revoke" })
  | (ExistingChange & { type: "match"; stripeInvoicePaymentId: string });

interface Mutation {
  orgId: string;
  invoiceId: string;
  actorId: string;
  requestKey: string;
  change: ExternalPaymentChange;
}

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function listExternalPayments(orgId: string, invoiceId: string) {
  if (!uuid.test(orgId) || !uuid.test(invoiceId)) return Promise.resolve([]);
  return db.select({ payment: externalPayments }).from(externalPayments)
    .innerJoin(invoices, and(eq(invoices.id, externalPayments.invoiceId), eq(invoices.connectionId, externalPayments.connectionId)))
    .innerJoin(stripeConnections, and(eq(stripeConnections.id, invoices.connectionId), eq(stripeConnections.orgId, externalPayments.orgId)))
    .where(and(eq(externalPayments.orgId, orgId), eq(externalPayments.invoiceId, invoiceId)))
    .orderBy(desc(externalPayments.createdAt), desc(externalPayments.id))
    .then((rows) => rows.map(({ payment }) => payment));
}

function validBusinessDate(value: string, zone: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== value) return false;
  let formatter;
  try { formatter = new Intl.DateTimeFormat("sv-SE", { timeZone: zone }); }
  catch { formatter = new Intl.DateTimeFormat("sv-SE", { timeZone: "UTC" }); }
  return value <= formatter.format(new Date());
}

function activeStatus(status: string) {
  return status === "reported" || status === "pending_reconciliation" || status === "verified";
}

export async function mutateExternalPayment({ orgId, invoiceId, actorId, requestKey, change }: Mutation) {
  if (![orgId, invoiceId, actorId].every((id) => uuid.test(id))) return "not_found";
  if (!/^[a-z0-9_-]{8,100}$/i.test(requestKey)) return "invalid";
  if (change.type !== "report" && (!uuid.test(change.id) || !Number.isSafeInteger(change.version) || change.version < 0)) return "invalid";
  if (change.type === "match" && !/^inpay_[a-z0-9]+$/i.test(change.stripeInvoicePaymentId)) return "invalid";
  // Remote I/O precedes row locks. Commit checks that the same Stripe credential
  // and projection are still current, and looks up the submitted payment by ID.
  const observation = change.type === "match"
    ? await readExternalStripeEvidence(orgId, invoiceId, change.stripeInvoicePaymentId)
    : null;

  return db.transaction(async (tx) => {
    const [scope] = await tx.select({ connection: stripeConnections, timezone: orgs.timezone }).from(invoices)
      .innerJoin(stripeConnections, eq(invoices.connectionId, stripeConnections.id))
      .innerJoin(orgs, eq(stripeConnections.orgId, orgs.id))
      .where(and(eq(invoices.id, invoiceId), eq(orgs.id, orgId), eq(orgs.ownerUserId, actorId)))
      .for("update", { of: stripeConnections });
    if (!scope) return "not_found";
    const [invoice] = await tx.select().from(invoices)
      .where(and(eq(invoices.id, invoiceId), eq(invoices.connectionId, scope.connection.id))).for("update");
    if (!invoice) return "not_found";
    const idempotencyKey = `external:${actorId}:${requestKey}`;
    const [previousEvent] = await tx.select({ id: receivableCaseEvents.id }).from(receivableCaseEvents)
      .where(and(eq(receivableCaseEvents.invoiceId, invoiceId), eq(receivableCaseEvents.idempotencyKey, idempotencyKey))).limit(1);
    if (previousEvent) return "duplicate";
    const identity = { orgId, invoiceId, connectionId: scope.connection.id };
    const scopedRows = and(eq(externalPayments.orgId, orgId), eq(externalPayments.invoiceId, invoiceId),
      eq(externalPayments.connectionId, scope.connection.id));
    const now = new Date();
    let current: ExternalPayment | undefined;
    let eventType: string;

    if (change.type === "report") {
      const { amount, method, paidOn, replacesId } = change;
      const reference = change.reference?.trim() || null;
      const referenceNormalized = reference?.normalize("NFKC").toLowerCase().replace(/\s+/g, " ") ?? null;
      const note = change.note?.trim() || null;
      if (scope.connection.status !== "active" || invoice.status !== "open" || invoice.amountRemaining <= 0
        || !Number.isInteger(amount) || amount <= 0 || amount > 2_147_483_647
        || !["bank_transfer", "check", "other"].includes(method)
        || !validBusinessDate(paidOn, scope.timezone) || (reference?.length ?? 0) > 160
        || (referenceNormalized?.length ?? 0) > 160 || (note?.length ?? 0) > 2000 || (!reference && !note)) return "invalid";
      if (replacesId) {
        if (!uuid.test(replacesId)) return "invalid";
        const [replaced] = await tx.select({ status: externalPayments.status }).from(externalPayments)
          .where(and(scopedRows, eq(externalPayments.id, replacesId))).limit(1);
        if (!replaced || activeStatus(replaced.status)) return "conflict";
      }
      [current] = await tx.insert(externalPayments).values({
        ...identity, amount, method, paidOn, replacesId, reference, referenceNormalized, note, currency: invoice.currency, recordedBy: actorId,
      }).onConflictDoNothing().returning();
      if (!current) return "conflict";
      eventType = "external_payment_reported";
    } else {
      const [row] = await tx.select().from(externalPayments).where(and(scopedRows, eq(externalPayments.id, change.id))).limit(1);
      if (!row) return "not_found";
      if (row.version !== change.version) return "conflict";
      const reason = change.reason?.trim() || null;
      if ((reason?.length ?? 0) > 300 || (["verify", "reject", "revoke", "match"].includes(change.type) && !reason)) return "invalid";
      const fields: Partial<typeof externalPayments.$inferInsert> = { version: row.version + 1, updatedAt: now };
      if (change.type === "start_review" && row.status === "reported") {
        fields.status = "pending_reconciliation";
        eventType = "external_payment_review_started";
      } else if (change.type === "verify" && row.status === "pending_reconciliation") {
        Object.assign(fields, { status: "verified", verifiedBy: actorId, verifiedAt: now, reason });
        eventType = "external_payment_verified";
      } else if (change.type === "reject" && (row.status === "reported" || row.status === "pending_reconciliation")) {
        Object.assign(fields, { status: "rejected", closedBy: actorId, closedAt: now, reason });
        eventType = "external_payment_rejected";
      } else if (change.type === "revoke" && row.status === "verified") {
        Object.assign(fields, { status: "revoked", closedBy: actorId, closedAt: now, reason });
        eventType = "external_payment_revoked";
      } else if (change.type === "match" && row.status === "verified" && !row.stripeInvoicePaymentId) {
        if (observation?.status !== "available" || scope.connection.status !== "active"
          || recoveryCredentialFingerprint(scope.connection) !== observation.credentialFingerprint
          || invoice.stripeProjectionVersion !== observation.projectionVersion) return "stripe_unconfirmed";
        const snapshot = observation.invoiceSnapshot;
        if (!snapshot || snapshot.status !== invoice.status || snapshot.amountPaid !== invoice.amountPaid
          || snapshot.amountRemaining !== invoice.amountRemaining) return "stripe_unconfirmed";
        const candidate = observation.candidates.find(({ id }) => id === change.stripeInvoicePaymentId);
        if (!candidate || candidate.kind !== "payment_record" || candidate.currency !== row.currency || row.currency !== invoice.currency
          || !Number.isInteger(candidate.amount) || candidate.amount <= 0 || candidate.amount > row.amount
          || candidate.amount > invoice.amountPaid
          || (candidate.amount < row.amount && (invoice.status !== "paid" || invoice.amountRemaining !== 0))) return "stripe_unconfirmed";
        const [claimed] = await tx.select({ id: externalPayments.id }).from(externalPayments)
          .where(and(eq(externalPayments.connectionId, scope.connection.id), eq(externalPayments.status, "verified"),
            eq(externalPayments.stripeInvoicePaymentId, candidate.id))).limit(1);
        if (claimed) return "conflict";
        Object.assign(fields, { stripeInvoicePaymentId: candidate.id, stripeAmount: candidate.amount, stripeMatchedAt: now,
          stripePaidAt: candidate.paidAt, stripePaymentKind: candidate.kind, reason });
        eventType = "external_payment_reconciled";
      } else return "conflict";
      [current] = await tx.update(externalPayments).set(fields)
        .where(and(scopedRows, eq(externalPayments.id, row.id), eq(externalPayments.version, row.version))).returning();
      if (!current) return "conflict";
    }

    await tx.insert(receivableCaseEvents).values({
      ...identity, actorId, source: "user", eventType, idempotencyKey,
      payload: { externalPaymentId: current.id, status: current.status, version: current.version,
        amount: current.amount, currency: current.currency, paidOn: current.paidOn,
        stripeInvoicePaymentId: current.stripeInvoicePaymentId, stripeAmount: current.stripeAmount, reason: current.reason },
    });
    if (eventType === "external_payment_reported") {
      await tx.insert(receivablesProductEvents).values({
        orgId, event: eventType, dedupeKey: `${orgId}:${eventType}:${current.id}`,
      }).onConflictDoNothing();
    }
    if (process.env.PAYMENT_LEDGER_WRITE_ENABLED === "1" && ["verify", "match", "revoke"].includes(change.type)) {
      await recordExternalPaymentFact(tx, current);
    }
    await invalidateCaseReminders(tx, invoiceId);
    return "applied";
  });
}
