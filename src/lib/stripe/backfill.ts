import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { customers, invoices, paymentFailures, stripeConnections } from "@/db/schema";
import { classifyDecline } from "./classify";
import { activeConnectionSnapshot } from "./connection-sync";
import type { HistoricalInvoice } from "./provider";

type ImportConnection = Pick<typeof stripeConnections.$inferSelect,
  "id" | "orgId" | "stripeAccountId" | "accessTokenEncrypted" | "scope" | "webhookSecretEncrypted">;

export async function importHistoricalInvoice(connection: ImportConnection, invoice: HistoricalInvoice): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(stripeConnections)
      .where(activeConnectionSnapshot(connection))
      .for("update");
    if (!current || !connection.stripeAccountId) return false;

    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`stripe-invoice:${invoice.stripeInvoiceId}`}))`);
    const [existing] = await tx.select({
      id: invoices.id, connectionId: invoices.connectionId, status: invoices.status,
      backfillStatus: invoices.backfillStatus,
    }).from(invoices).where(eq(invoices.stripeInvoiceId, invoice.stripeInvoiceId));
    if (existing) {
      if (existing.connectionId !== current.id || existing.status !== "open" || existing.backfillStatus !== null) return false;
      const updated = await tx.update(invoices).set({ backfillStatus: "imported" })
        .where(and(eq(invoices.id, existing.id), eq(invoices.connectionId, current.id), eq(invoices.status, "open")))
        .returning({ id: invoices.id });
      return updated.length > 0;
    }

    const [customer] = await tx.insert(customers).values({
      connectionId: current.id,
      stripeCustomerId: invoice.stripeCustomerId,
      email: invoice.customerEmail,
      name: invoice.customerName,
    }).onConflictDoUpdate({
      target: [customers.connectionId, customers.stripeCustomerId],
      set: { email: invoice.customerEmail },
    }).returning({ id: customers.id });
    const [inserted] = await tx.insert(invoices).values({
      connectionId: current.id,
      stripeInvoiceId: invoice.stripeInvoiceId,
      customerId: customer.id,
      amountDue: invoice.amountDue,
      amountTotal: invoice.amountTotal,
      amountRemaining: invoice.amountRemaining,
      currency: invoice.currency,
      status: invoice.status,
      dueDate: invoice.dueDate,
      hostedUrl: invoice.hostedUrl,
      createdAtStripe: invoice.createdAtStripe,
      backfillStatus: "imported",
    }).returning({ id: invoices.id });
    if (invoice.status === "open" && invoice.declineCode) {
      await tx.insert(paymentFailures).values({
        connectionId: current.id,
        invoiceId: inserted.id,
        declineCode: invoice.declineCode,
        failureCategory: classifyDecline(invoice.declineCode),
        occurredAt: invoice.createdAtStripe,
      });
    }
    return true;
  });
}
