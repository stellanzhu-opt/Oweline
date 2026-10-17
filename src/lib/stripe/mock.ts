import { eq, and } from "drizzle-orm";
import { db } from "@/db";
import { stripeConnections, invoices, customers } from "@/db/schema";
import type { StripeProvider } from "./provider";
import { encrypt } from "@/lib/crypto";

export const mockProvider: StripeProvider = {
  mode: "mock",
  async reconcile(connectionId: string) {
    const rows = await db.select({ id: invoices.id }).from(invoices).where(eq(invoices.connectionId, connectionId));
    await db.update(stripeConnections).set({ lastSyncAt: new Date() }).where(eq(stripeConnections.id, connectionId));
    return { synced: rows.length };
  },
};

/** Simulate a completed Connect OAuth authorization (mock mode). */
export async function simulateConnect(orgId: string) {
  await db
    .update(stripeConnections)
    .set({
      status: "active",
      stripeAccountId: "acct_1DemoMerchant",
      scope: "read_only",
      accessTokenEncrypted: encrypt("sk_mock_demo_token"),
    })
    .where(eq(stripeConnections.orgId, orgId));
}

export async function simulateDisconnect(orgId: string) {
  await db
    .update(stripeConnections)
    .set({ status: "disconnected", accessTokenEncrypted: null })
    .where(eq(stripeConnections.orgId, orgId));
}

/** Build a realistic Stripe event payload from a random open invoice. */
export async function buildSimulatedEvent(kind: "payment_failed" | "invoice_paid") {
  const rows = await db
    .select({
      invoiceId: invoices.stripeInvoiceId,
      status: invoices.status,
      disputeOpen: invoices.disputeOpen,
      customerId: customers.stripeCustomerId,
    })
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .where(and(eq(invoices.status, "open"), eq(invoices.disputeOpen, false)));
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
