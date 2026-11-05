import { eq, and, gte, desc, isNotNull, isNull } from "drizzle-orm";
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
  async getInvoiceStatus(connectionId: string, invoiceId: string) {
    const [row] = await db.select({ status: invoices.status, disputeOpen: invoices.disputeOpen }).from(invoices)
      .where(and(eq(invoices.connectionId, connectionId), eq(invoices.stripeInvoiceId, invoiceId))).limit(1);
    return row ?? null;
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
      amountTotal: inv.amountTotal,
      amountRemaining: inv.amountRemaining,
      currency: inv.currency,
      status: inv.status,
      dueDate: inv.dueDate,
      hostedUrl: inv.hostedUrl,
      createdAtStripe: inv.createdAtStripe,
      declineCode: fail ?? null,
    }));
  },
};

export function mockAccountIdForOrg(orgId: string): string {
  return `acct_sim_${orgId.replace(/[^a-zA-Z0-9]/g, "")}`;
}

export type SimulateConnectResult =
  | { ok: true; connectionId: string }
  | { ok: false; reason: "already_connected" | "account_conflict" };

/**
 * Activate the org's unused signup placeholder. Existing business connections
 * are never overwritten, and each org gets a synthetic account id that cannot
 * collide with another tenant under the global account-id uniqueness rule.
 */
export async function simulateConnect(
  orgId: string,
): Promise<SimulateConnectResult> {
  const [active] = await db
    .select({ id: stripeConnections.id })
    .from(stripeConnections)
    .where(and(
      eq(stripeConnections.orgId, orgId),
      eq(stripeConnections.status, "active"),
      isNotNull(stripeConnections.stripeAccountId),
    ))
    .limit(1);
  if (active) return { ok: false, reason: "already_connected" };

  const values = {
    status: "active",
    stripeAccountId: mockAccountIdForOrg(orgId),
    scope: "read_only",
    accessTokenEncrypted: encrypt("sk_mock_demo_token"),
  };

  const [placeholder] = await db
    .select({ id: stripeConnections.id })
    .from(stripeConnections)
    .where(and(
      eq(stripeConnections.orgId, orgId),
      eq(stripeConnections.status, "disconnected"),
      isNull(stripeConnections.stripeAccountId),
    ))
    .orderBy(desc(stripeConnections.createdAt))
    .limit(1);

  try {
    if (placeholder) {
      const [updated] = await db
        .update(stripeConnections)
        .set(values)
        .where(eq(stripeConnections.id, placeholder.id))
        .returning({ id: stripeConnections.id });
      if (updated) return { ok: true, connectionId: updated.id };
    }

    const [inserted] = await db
      .insert(stripeConnections)
      .values({ orgId, ...values })
      .returning({ id: stripeConnections.id });
    return { ok: true, connectionId: inserted.id };
  } catch {
    return { ok: false, reason: "account_conflict" };
  }
}

export async function simulateDisconnect(connectionId: string) {
  await db
    .update(stripeConnections)
    .set({
      status: "disconnected",
      stripeAccountId: null,
      accessTokenEncrypted: null,
      webhookSecretEncrypted: null,
      scope: null,
    })
    .where(eq(stripeConnections.id, connectionId));
}

/** Build a realistic Stripe event payload from a random open invoice of THIS org. */
export async function buildSimulatedEvent(kind: "payment_failed" | "invoice_paid", orgId: string) {
  const rows = await db
    .select({
      invoiceId: invoices.stripeInvoiceId,
      status: invoices.status,
      disputeOpen: invoices.disputeOpen,
      customerId: customers.stripeCustomerId,
      connectionAccountId: stripeConnections.stripeAccountId,
    })
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .innerJoin(stripeConnections, eq(stripeConnections.id, invoices.connectionId))
    .where(and(
      eq(invoices.status, "open"),
      eq(invoices.disputeOpen, false),
      eq(stripeConnections.orgId, orgId),
      eq(stripeConnections.status, "active"),
      isNotNull(stripeConnections.stripeAccountId),
    ));
  if (rows.length === 0) return null;
  const inv = rows[Math.floor(Math.random() * rows.length)];
  if (!inv.connectionAccountId) return null;
  const eventId = `evt_sim_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  if (kind === "invoice_paid") {
    return { id: eventId, type: "invoice.paid", account: inv.connectionAccountId, data: { object: { id: inv.invoiceId, customer: inv.customerId, amount_paid: 0 } } };
  }
  const codes = ["generic_decline", "insufficient_funds", "expired_card", "do_not_honor", "card_lost"];
  return {
    id: eventId,
    type: "invoice.payment_failed",
    account: inv.connectionAccountId,
    data: { object: { id: inv.invoiceId, customer: inv.customerId, decline_code: codes[Math.floor(Math.random() * codes.length)] } },
  };
}
