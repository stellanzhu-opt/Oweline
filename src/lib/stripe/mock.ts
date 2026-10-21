import { eq, and, gte, desc } from "drizzle-orm";
import { db } from "@/db";
import { stripeConnections, invoices, customers, paymentFailures } from "@/db/schema";
import type { StripeProvider, HistoricalInvoice } from "./provider";
import { encrypt } from "@/lib/crypto";

export const mockProvider: StripeProvider = {
  mode: "mock",
  async reconcile(connectionId: string) {
    const rows = await db.select({ id: invoices.id }).from(invoices).where(eq(invoices.connectionId, connectionId));
    await db.update(stripeConnections).set({ lastSyncAt: new Date() }).where(eq(stripeConnections.id, connectionId));
    return { synced: rows.length };
  },
  /**
   * Mock historical import: derives from the deterministic demo seed (same rows
   * a real Stripe account would return). Rows already stored locally come back
   * so re-import stays idempotent through the upsert path.
   */
  async fetchHistoricalInvoices(connectionId: string, sinceDays = 90): Promise<HistoricalInvoice[]> {
    const cutoff = new Date(Date.now() - sinceDays * 86_400_000);
    const rows = await db
      .select({ inv: invoices, cust: customers, fail: paymentFailures.declineCode })
      .from(invoices)
      .innerJoin(customers, eq(customers.id, invoices.customerId))
      .leftJoin(paymentFailures, eq(paymentFailures.invoiceId, invoices.id))
      .where(and(eq(invoices.connectionId, connectionId), gte(invoices.createdAtStripe, cutoff)))
      .orderBy(desc(invoices.createdAtStripe))
      .limit(200);
    return rows.map(({ inv, cust, fail }) => ({
      stripeInvoiceId: inv.stripeInvoiceId,
      stripeCustomerId: cust.stripeCustomerId,
      customerEmail: cust.email,
      customerName: cust.name,
      amountDue: inv.amountDue,
      currency: inv.currency,
      status: inv.status,
      dueDate: inv.dueDate,
      hostedUrl: inv.hostedUrl,
      createdAtStripe: inv.createdAtStripe,
      declineCode: fail ?? null,
    }));
  },
};

/** Simulate a completed Connect OAuth authorization (mock mode). Upsert: signup
 * orgs start with a disconnected row, but never silently update 0 rows. */
export async function simulateConnect(orgId: string) {
  const values = {
    status: "active",
    stripeAccountId: "acct_1DemoMerchant",
    scope: "read_only",
    accessTokenEncrypted: encrypt("sk_mock_demo_token"),
  };
  const [existing] = await db.select({ id: stripeConnections.id }).from(stripeConnections).where(eq(stripeConnections.orgId, orgId)).limit(1);
  if (existing) {
    await db.update(stripeConnections).set(values).where(eq(stripeConnections.id, existing.id));
  } else {
    await db.insert(stripeConnections).values({ orgId, ...values });
  }
}

export async function simulateDisconnect(orgId: string) {
  await db
    .update(stripeConnections)
    .set({ status: "disconnected", accessTokenEncrypted: null })
    .where(eq(stripeConnections.orgId, orgId));
}

/** Build a realistic Stripe event payload from a random open invoice of THIS org. */
export async function buildSimulatedEvent(kind: "payment_failed" | "invoice_paid", orgId: string) {
  const rows = await db
    .select({
      invoiceId: invoices.stripeInvoiceId,
      status: invoices.status,
      disputeOpen: invoices.disputeOpen,
      customerId: customers.stripeCustomerId,
    })
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .innerJoin(stripeConnections, eq(stripeConnections.id, invoices.connectionId))
    .where(and(eq(invoices.status, "open"), eq(invoices.disputeOpen, false), eq(stripeConnections.orgId, orgId)));
  if (rows.length === 0) return null;
  const inv = rows[Math.floor(Math.random() * rows.length)];
  const eventId = `evt_sim_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  if (kind === "invoice_paid") {
    return { id: eventId, type: "invoice.paid", account: "acct_1DemoMerchant", data: { object: { id: inv.invoiceId, customer: inv.customerId, amount_paid: 0 } } };
  }
  const codes = ["generic_decline", "insufficient_funds", "expired_card", "do_not_honor", "card_lost"];
  return {
    id: eventId,
    type: "invoice.payment_failed",
    account: "acct_1DemoMerchant",
    data: { object: { id: inv.invoiceId, customer: inv.customerId, decline_code: codes[Math.floor(Math.random() * codes.length)] } },
  };
}
