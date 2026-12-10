import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { customers, invoices, orgs, paymentFailures, receivablesProductEvents, stripeConnections, users } from "@/db/schema";
import * as backfill from "@/lib/stripe/backfill";
import { recordReconcileOutcome, stripeSyncState } from "@/lib/stripe/connection-sync";
import type { HistoricalInvoice } from "@/lib/stripe/provider";
import { createBillingTestDb, type BillingTestDb } from "./helpers/billing-db";

describe("Stripe historical invoice import", () => {
  let fixture: BillingTestDb;
  let original: typeof stripeConnections.$inferSelect;
  let other: typeof stripeConnections.$inferSelect;

  const invoice: HistoricalInvoice = {
    stripeInvoiceId: "in_backfill", stripeCustomerId: "cus_backfill",
    customerEmail: "buyer@example.com", customerName: "Buyer",
    amountDue: 1000, amountTotal: 1000, amountRemaining: 1000, currency: "usd",
    status: "open", dueDate: new Date("2026-01-03"), hostedUrl: null,
    createdAtStripe: new Date("2026-01-01"), declineCode: "expired_card",
  };

  beforeAll(async () => {
    fixture = await createBillingTestDb();
    async function connection(name: string) {
      const email = `${name}@example.com`;
      const [user] = await fixture.db.insert(users).values({ email, emailNormalized: email }).returning();
      const [org] = await fixture.db.insert(orgs).values({
        ownerUserId: user.id, name, brandName: name, replyToEmail: email,
      }).returning();
      const [connection] = await fixture.db.insert(stripeConnections).values({
        orgId: org.id, stripeAccountId: `acct_${name}`, status: "active",
      }).returning();
      return connection;
    }
    original = await connection("original");
    other = await connection("other");
  }, 60_000);

  afterAll(async () => fixture?.cleanup());

  it("keeps parallel imports to one invoice and one failure", async () => {
    const results = await Promise.all([
      backfill.importHistoricalInvoice(original, invoice),
      backfill.importHistoricalInvoice(original, invoice),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const rows = await fixture.db.select().from(invoices).where(eq(invoices.stripeInvoiceId, invoice.stripeInvoiceId));
    expect(rows).toHaveLength(1);
    expect(rows[0].backfillStatus).toBe("imported");
    expect(await fixture.db.select().from(paymentFailures).where(eq(paymentFailures.invoiceId, rows[0].id))).toHaveLength(1);
  });

  it("cannot change an existing invoice in another workspace or create a shadow customer", async () => {
    const external = { ...invoice, stripeInvoiceId: "in_external" };
    await backfill.importHistoricalInvoice(original, external);
    const [row] = await fixture.db.select().from(invoices).where(eq(invoices.stripeInvoiceId, external.stripeInvoiceId));
    await fixture.db.update(invoices).set({ backfillStatus: null }).where(eq(invoices.id, row.id));
    expect(await backfill.importHistoricalInvoice(other, external)).toBe(false);
    const [unchanged] = await fixture.db.select().from(invoices).where(eq(invoices.id, row.id));
    expect(unchanged.backfillStatus).toBeNull();
    expect(await fixture.db.select().from(customers).where(eq(customers.connectionId, other.id))).toHaveLength(0);
  });

  it("refuses to import after the connection credentials change", async () => {
    await fixture.db.update(stripeConnections)
      .set({ accessTokenEncrypted: "rotated" })
      .where(eq(stripeConnections.id, other.id));
    expect(await backfill.importHistoricalInvoice(other, { ...invoice, stripeInvoiceId: "in_stale" })).toBe(false);
  });

  it("cannot clear independent sending locks or record a result for a stale credential", async () => {
    await fixture.db.update(stripeConnections)
      .set({ sendLockedReason: "plan_connection_limit", syncFailures: 2 })
      .where(eq(stripeConnections.id, original.id));
    const [beforeRotation] = await fixture.db.select().from(stripeConnections).where(eq(stripeConnections.id, other.id));
    await fixture.db.update(stripeConnections)
      .set({ webhookSecretEncrypted: "rotated" })
      .where(eq(stripeConnections.id, other.id));
    await recordReconcileOutcome(original, "success", new Date());
    await recordReconcileOutcome(beforeRotation, "success", new Date());
    const [current] = await fixture.db.select().from(stripeConnections).where(eq(stripeConnections.id, original.id));
    const [rotated] = await fixture.db.select().from(stripeConnections).where(eq(stripeConnections.id, other.id));
    expect(current.sendLockedReason).toBe("plan_connection_limit");
    expect(current.syncFailures).toBe(0);
    expect(rotated.syncFailures).toBe(0);
    expect(rotated.lastSyncAt).toBeNull();
    expect(await fixture.db.select().from(receivablesProductEvents)
      .where(eq(receivablesProductEvents.orgId, other.orgId))).toHaveLength(0);
  });

  it("distinguishes a complete empty sync from a partial one and preserves other locks", async () => {
    const now = new Date();
    await fixture.db.update(stripeConnections).set({ lastSyncAt: null }).where(eq(stripeConnections.id, original.id));
    await recordReconcileOutcome(original, "partial", now);
    const [partial] = await fixture.db.select().from(stripeConnections).where(eq(stripeConnections.id, original.id));
    expect(stripeSyncState(partial, 0)).toBe("partial");
    expect(partial.lastSyncAt).toBeNull();
    expect(partial.sendLockedReason).toBe("plan_connection_limit");
    await recordReconcileOutcome(original, "success", now);
    const [complete] = await fixture.db.select().from(stripeConnections).where(eq(stripeConnections.id, original.id));
    expect(stripeSyncState(complete, 0)).toBe("empty");
    const events = await fixture.db.select().from(receivablesProductEvents)
      .where(eq(receivablesProductEvents.orgId, original.orgId));
    expect(events).toMatchObject([{ event: "initial_sync_completed" }]);
  });
});
