import type Stripe from "stripe";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { customers, dunningEvents, dunningRules, invoices, orgs, paymentFailures, stripeConnections, users } from "@/db/schema";
import { applyStripeInvoiceProjection } from "@/lib/stripe/invoice-projection";
import { getCaseState, mutateCase } from "@/lib/receivables/cases";
import { createBillingTestDb, type BillingTestDb } from "./helpers/billing-db";

describe("shared Stripe invoice projection", () => {
  let fixture: BillingTestDb;
  let connection: typeof stripeConnections.$inferSelect;
  let actorId: string;
  const remote = {
    id: "in_projection", customer: "cus_projection", amount_due: 1000,
    amount_remaining: 600, amount_paid: 400, total: 1000, currency: "usd",
    status: "open", created: 1790000000, attempt_count: 1, next_payment_attempt: 1790000001,
  } as Stripe.Invoice;
  const context = {
    declineCode: "expired_card", failureCode: "card_declined",
    paymentIntentStatus: "requires_payment_method", disputeOpen: true,
  };
  const customer = { stripeCustomerId: "cus_projection", email: "", name: null };

  beforeAll(async () => {
    fixture = await createBillingTestDb();
    const email = "stripe-projection@example.com";
    const [user] = await db.insert(users).values({ email, emailNormalized: email }).returning();
    actorId = user.id;
    const [org] = await db.insert(orgs).values({ ownerUserId: user.id, name: "Projection", brandName: "Projection", replyToEmail: email }).returning();
    [connection] = await db.insert(stripeConnections).values({ orgId: org.id, stripeAccountId: "acct_projection", status: "active" }).returning();
  }, 60_000);
  afterAll(async () => fixture?.cleanup());

  it("records an early partial payment once when it covers the promise", async () => {
    const invoice = { ...remote, id: "in_promise_projection" };
    const apply = (version: number | null, projected: Stripe.Invoice) => db.transaction((tx) =>
      applyStripeInvoiceProjection(tx, { connection, invoice: projected, customer, paymentContext: null, version, allowOutbound: false }));
    await apply(null, invoice);
    const [local] = await db.select().from(invoices).where(eq(invoices.stripeInvoiceId, invoice.id));
    const dueDate = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    expect(await mutateCase({ orgId: connection.orgId, actorId, invoiceId: local.id,
      requestKey: "stripe-early-partial", change: { type: "create_promise", amount: 200, dueDate, source: "email" } })).toBe("applied");
    const paid = { ...invoice, amount_paid: 600, amount_remaining: 400 };
    await apply(1, paid);
    await apply(2, paid);
    const state = await getCaseState(connection.orgId, local.id);
    expect(state.cases[0]).toMatchObject({ status: "kept", currency: "usd" });
    expect(state.events.filter((event) => event.eventType === "promise_kept")).toHaveLength(1);
    expect(state.tasks[0]).toMatchObject({ status: "completed" });
    const [current] = await db.select().from(invoices).where(eq(invoices.id, local.id));
    expect(current).toMatchObject({ status: "open", amountRemaining: 400, promisedPaymentDate: null });
  });

  it("preserves actual payment amounts, persists invoices without recipients, and rejects an old projection", async () => {
    const apply = (version: number | null, invoice: Stripe.Invoice, paymentContext = context) =>
      db.transaction((tx) => applyStripeInvoiceProjection(tx, { connection, invoice, customer, paymentContext, version, allowOutbound: false }));
    await apply(null, remote);
    expect((await db.select().from(customers))[0].email).toBe("");
    const [initial] = await db.select().from(invoices).where(eq(invoices.stripeInvoiceId, remote.id));
    expect(initial).toMatchObject({ amountPaid: 400, amountRemaining: 600, disputeOpen: true, stripeProjectionVersion: 1 });
    expect(initial.stripePaymentContext).toMatchObject({ nextPaymentAttempt: 1790000001, attemptCount: 1, disputeState: "open" });

    await apply(1, { ...remote, status: "paid", amount_paid: 1000, amount_remaining: 0 }, { ...context, disputeOpen: false });
    await expect(apply(1, remote)).rejects.toThrow("stripe_projection_conflict");
    const [paid] = await db.select().from(invoices).where(eq(invoices.id, initial.id));
    expect(paid).toMatchObject({ status: "paid", amountPaid: 1000, amountRemaining: 0, disputeOpen: false });
    const failures = await db.select().from(paymentFailures).where(eq(paymentFailures.invoiceId, initial.id));
    expect(failures).toHaveLength(1);
    expect(failures[0].resolvedAt).toBeInstanceOf(Date);
  });

  it("preserves a known dispute when payment reads are limited and revokes only on transition", async () => {
    const invoice = { ...remote, id: "in_dispute_projection" };
    const [rule] = await db.insert(dunningRules).values({
      orgId: connection.orgId, category: "expired", offsetDays: 3, requireApproval: false,
    }).returning();
    const [held] = await db.transaction(async (tx) => {
      await applyStripeInvoiceProjection(tx, {
        connection, invoice, customer, paymentContext: { ...context, disputeOpen: false }, version: null, allowOutbound: false,
      });
      return tx.select().from(invoices).where(eq(invoices.stripeInvoiceId, invoice.id));
    });
    await db.insert(dunningEvents).values({ invoiceId: held.id, ruleId: rule.id });
    await db.transaction((tx) => applyStripeInvoiceProjection(tx, {
      connection, invoice, customer, paymentContext: context, version: 1, allowOutbound: false,
    }));
    const result = await db.transaction((tx) => applyStripeInvoiceProjection(tx, {
      connection, invoice, customer, paymentContext: null, permissionLimited: true, version: 2, allowOutbound: false,
    }));
    expect(result.state).toBe("partial");
    const [current] = await db.select().from(invoices).where(eq(invoices.id, held.id));
    expect(current.disputeOpen).toBe(true);
    expect(current.stripePaymentContext).toMatchObject({ disputeState: "unknown", paymentContextStatus: "permission_limited" });
    const [currentRule] = await db.select().from(dunningRules).where(eq(dunningRules.id, rule.id));
    expect(currentRule).toMatchObject({ requireApproval: true, version: 2 });
    const [event] = await db.select().from(dunningEvents).where(eq(dunningEvents.invoiceId, held.id));
    expect(event).toMatchObject({ status: "skipped", cancelReason: "dispute_open" });
  });

  it("does not erase an existing contact when a second invoice has incomplete customer reads", async () => {
    const stripeCustomerId = "cus_known_contact";
    const known = { ...customer, stripeCustomerId, email: "known@example.com", name: "Known" };
    await db.transaction((tx) => applyStripeInvoiceProjection(tx, {
      connection, invoice: { ...remote, id: "in_known_contact", customer: stripeCustomerId },
      customer: known, paymentContext: context, version: null, allowOutbound: false,
    }));
    const missing = { ...known, email: "", name: null };
    await db.transaction((tx) => applyStripeInvoiceProjection(tx, {
      connection, invoice: { ...remote, id: "in_hidden_contact", customer: stripeCustomerId },
      customer: missing, preserveExistingContact: true, paymentContext: context,
      permissionLimited: true, version: null, allowOutbound: false,
    }));
    const [contact] = await db.select().from(customers).where(eq(customers.stripeCustomerId, stripeCustomerId));
    expect(contact).toMatchObject({ email: "known@example.com", name: "Known" });
    const [projected] = await db.select().from(invoices).where(eq(invoices.stripeInvoiceId, "in_hidden_contact"));
    expect(projected.stripePaymentContext).toMatchObject({ recipientMissing: true });
  });

  it("keeps a verified failure signal even if Stripe has cleared the payment error", async () => {
    const invoice = { ...remote, id: "in_failed_without_error" };
    const paymentContext = { declineCode: null, failureCode: null, paymentIntentStatus: null, disputeOpen: false };
    await db.transaction((tx) => applyStripeInvoiceProjection(tx, {
      connection, invoice, customer, paymentContext, version: null, allowOutbound: false,
      eventType: "invoice.payment_failed",
    }));
    await db.transaction((tx) => applyStripeInvoiceProjection(tx, {
      connection, invoice, customer, paymentContext, version: 1, allowOutbound: false,
    }));
    const [projected] = await db.select().from(invoices).where(eq(invoices.stripeInvoiceId, invoice.id));
    expect(projected.stripePaymentContext).toMatchObject({ failureWithoutDetails: true });
    const failures = await db.select().from(paymentFailures).where(eq(paymentFailures.invoiceId, projected.id));
    expect(failures).toHaveLength(1);
    expect(failures[0].failureCategory).toBe("unknown");
  });
});
