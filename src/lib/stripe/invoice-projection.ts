import type Stripe from "stripe";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { DbExecutor } from "@/db/executor";
import { customers, dunningEvents, dunningRules, invoices, paymentFailures, paymentLedgerCoverage, stripeConnections } from "@/db/schema";
import { recordPaymentFacts } from "@/lib/receivables/payment-ledger";
import { recordReceivableResolution } from "@/lib/receivables/resolution-metric";
import type { PaymentSnapshot } from "./payment-ledger-snapshot";
import { invoiceDueDate } from "@/lib/dunning/business-safety";
import { reconcileCaseFromProjection } from "@/lib/receivables/cases";
import { enqueueEligibleWebhookEvent } from "@/lib/webhooks/dispatch";
import { activeConnectionSnapshot } from "./connection-sync";
import { classifyDecline } from "./classify";
import { stripePaymentFacts, type InvoicePaymentContext } from "./payment-context";
import { settleTerminalInvoice } from "./terminal-invoice";

export class ProjectionConflict extends Error {
  constructor() { super("stripe_projection_conflict"); }
}

export type InvoiceProjectionResult = {
  state: "synced" | "partial" | "skipped";
  reason?: string;
  missingRecipient?: boolean;
  notifyPaid?: boolean;
  ledgerComplete?: boolean;
};

export interface ProjectedCustomer {
  stripeCustomerId: string;
  email: string;
  name: string | null;
  metadata?: Record<string, string>;
}

export async function applyStripeInvoiceProjection(tx: DbExecutor, input: {
  connection: typeof stripeConnections.$inferSelect;
  invoice: Stripe.Invoice;
  customer: ProjectedCustomer;
  paymentContext: InvoicePaymentContext | null;
  permissionLimited?: boolean;
  preserveExistingContact?: boolean;
  version: number | null;
  allowOutbound: boolean;
  eventType?: string;
  disputeId?: string;
  observedAt?: Date;
  ledgerSnapshot?: PaymentSnapshot;
  ledgerBackfill?: boolean;
}): Promise<InvoiceProjectionResult> {
  const { connection, invoice, customer, paymentContext } = input;
  const [active] = await tx.select({ id: stripeConnections.id }).from(stripeConnections)
    .where(activeConnectionSnapshot(connection)).for("update");
  if (!active) return { state: "skipped", reason: "stale_connection" };

  // Share the insert lock with historical import, including when no row exists.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`stripe-invoice:${invoice.id}`}))`);
  const [previous] = await tx.select().from(invoices).where(eq(invoices.stripeInvoiceId, invoice.id)).for("update");
  if (previous && previous.connectionId !== connection.id) return { state: "partial", reason: "invoice_ownership_conflict" };
  if ((previous?.stripeProjectionVersion ?? null) !== input.version) throw new ProjectionConflict();

  const [localCustomer] = await tx.insert(customers).values({
    ...customer, connectionId: connection.id,
  }).onConflictDoUpdate({
    target: [customers.connectionId, customers.stripeCustomerId],
    set: {
      email: input.preserveExistingContact && !customer.email ? undefined : customer.email,
      name: input.preserveExistingContact && !customer.name ? undefined : customer.name,
      metadata: customer.metadata,
      stripeCustomerId: customer.stripeCustomerId,
    },
  }).returning({ id: customers.id });
  const status = invoice.status ?? "unknown";
  const unixPaidAt = invoice.status_transitions?.paid_at;
  const disputeOpen = paymentContext?.disputeOpen ?? previous?.disputeOpen ?? false;
  const code = paymentContext?.declineCode ?? paymentContext?.failureCode ?? null;
  const intentStatus = paymentContext?.paymentIntentStatus;
  const failureWithoutDetails = status === "open" && !code
    && !["succeeded", "processing", "requires_capture"].includes(intentStatus ?? "")
    && (input.eventType === "invoice.payment_failed" || previous?.stripePaymentContext?.failureWithoutDetails === true
      || (intentStatus === "requires_payment_method" && invoice.attempt_count > 0 && invoice.collection_method === "charge_automatically"));
  const values = {
    customerId: localCustomer.id,
    amountDue: invoice.amount_due,
    amountTotal: invoice.total ?? invoice.amount_due,
    amountPaid: invoice.amount_paid,
    amountRemaining: invoice.amount_remaining,
    currency: invoice.currency,
    status,
    dueDate: invoiceDueDate(invoice),
    paidAt: unixPaidAt ? new Date(unixPaidAt * 1000) : status === "paid" ? previous?.paidAt ?? null : null,
    hostedUrl: invoice.hosted_invoice_url ?? null,
    disputeOpen,
    stripeProjectionVersion: (input.version ?? 0) + 1,
    remoteStatusCheckedAt: new Date(),
    stripePaymentContext: {
      ...stripePaymentFacts(invoice, paymentContext),
      recipientMissing: !customer.email,
      failureWithoutDetails,
    },
  };
  const [local] = previous
    ? await tx.update(invoices).set(values).where(and(
      eq(invoices.id, previous.id), eq(invoices.connectionId, connection.id),
      eq(invoices.stripeProjectionVersion, previous.stripeProjectionVersion),
    )).returning({ id: invoices.id })
    : await tx.insert(invoices).values({
      ...values, connectionId: connection.id, stripeInvoiceId: invoice.id, createdAtStripe: new Date(invoice.created * 1000),
    }).returning({ id: invoices.id });
  if (!local) throw new ProjectionConflict();
  const ledgerComplete = input.ledgerSnapshot
    ? await recordPaymentFacts(tx, { orgId: connection.orgId, connectionId: connection.id, invoiceId: local.id, currency: invoice.currency },
      input.ledgerSnapshot.facts, input.ledgerSnapshot.complete)
    : undefined;
  if (ledgerComplete === false) {
    await tx.update(paymentLedgerCoverage).set({
      failureCode: "invoice_evidence_incomplete", lastCompleteAt: null, coveredThrough: null,
      ...(input.ledgerBackfill ? {} : { cursor: null, scanStartedAt: null }),
    })
      .where(eq(paymentLedgerCoverage.connectionId, connection.id));
  }

  if (previous && ["open", "paid", "void", "uncollectible"].includes(status)) {
    await reconcileCaseFromProjection(tx, {
      invoiceId: local.id, amountPaid: invoice.amount_paid, currency: invoice.currency,
      status, checkedAt: values.remoteStatusCheckedAt, observedAt: input.observedAt,
    });
  }

  const notifyPaid = status === "paid" && (previous ? previous.status !== "paid" : input.eventType === "invoice.paid");
  if (["paid", "void", "uncollectible"].includes(status)) {
    if (previous && !["paid", "void", "uncollectible"].includes(previous.status)) {
      await recordReceivableResolution(tx, connection.orgId, local.id);
    }
    const resolution = await settleTerminalInvoice(local.id, status, values.paidAt, tx, true);
    if (notifyPaid && input.allowOutbound) {
      await enqueueEligibleWebhookEvent(tx, connection.orgId, "invoice.paid", {
        invoiceId: invoice.id, amountPaid: invoice.amount_paid, resolution,
      });
    }
  } else if (status === "open" && (code || intentStatus === "requires_action" || failureWithoutDetails)) {
      const [failure] = await tx.select({ id: paymentFailures.id, declineCode: paymentFailures.declineCode, failureCategory: paymentFailures.failureCategory })
        .from(paymentFailures).where(and(eq(paymentFailures.invoiceId, local.id), isNull(paymentFailures.resolvedAt)))
        .orderBy(desc(paymentFailures.occurredAt)).limit(1);
      const declineCode = paymentContext?.declineCode ?? null;
      const decline = {
        declineCode,
        failureCategory: declineCode ? classifyDecline(declineCode)
          : intentStatus === "requires_action" ? "hard" as const : "unknown" as const,
      };
      if (!failure) {
        await tx.insert(paymentFailures).values({ ...decline, connectionId: connection.id, invoiceId: local.id });
      } else if (failure.declineCode !== declineCode || failure.failureCategory !== decline.failureCategory
        || (previous?.stripePaymentContext?.attemptCount as number ?? -1) < invoice.attempt_count) {
        await tx.update(paymentFailures).set({ ...decline, occurredAt: new Date() }).where(eq(paymentFailures.id, failure.id));
      }
  }

  if (disputeOpen && !previous?.disputeOpen) {
    await tx.update(dunningEvents).set({ status: "skipped", cancelReason: "dispute_open", lockedUntil: null })
      .where(and(eq(dunningEvents.invoiceId, local.id), inArray(dunningEvents.status, ["pending", "approved", "awaiting_approval", "paused", "failed", "partially_sent"])));
    await tx.update(dunningRules).set({ requireApproval: true, version: sql`${dunningRules.version} + 1` })
      .where(and(eq(dunningRules.orgId, connection.orgId), eq(dunningRules.requireApproval, false)));
    if (input.allowOutbound) await enqueueEligibleWebhookEvent(tx, connection.orgId, "invoice.dispute_opened", {
      invoiceId: invoice.id, disputeId: input.disputeId ?? null,
    });
  }
  return {
    state: input.permissionLimited ? "partial" : "synced",
    reason: input.permissionLimited ? "permission_limited" : undefined,
    missingRecipient: !customer.email,
    notifyPaid,
    ledgerComplete,
  };
}
