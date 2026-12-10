import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { customers, invoices, orgs, paymentFacts, paymentLedgerCoverage, stripeConnections, users } from "@/db/schema";
import { closedUtcDay, getRecoverySummary } from "@/lib/reports/recovery-summary";
import { recoveryCredentialFingerprint } from "@/lib/stripe/recovery-links";
import { createBillingTestDb, type BillingTestDb } from "./helpers/billing-db";

let fixture: BillingTestDb;
beforeAll(async () => { fixture = await createBillingTestDb(); }, 60_000);
afterAll(async () => { await fixture?.cleanup(); vi.unstubAllEnvs(); });

it("selects the ledger only for covered, balanced periods, grouped by currency", async () => {
  vi.stubEnv("RECEIVABLES_LEDGER_READ_ORGS", "*");
  const email = "ledger-summary@example.com";
  const [owner] = await db.insert(users).values({ email, emailNormalized: email }).returning();
  const [org] = await db.insert(orgs).values({ ownerUserId: owner.id, name: "Ledger", brandName: "Ledger", replyToEmail: email }).returning();
  const [connection] = await db.insert(stripeConnections).values({ orgId: org.id, stripeAccountId: "acct_ledger_reports", status: "active" }).returning();
  const [customer] = await db.insert(customers).values({ connectionId: connection.id, email }).returning();
  const start = new Date("2026-11-01T00:00:00Z");
  const end = new Date("2026-11-08T00:00:00Z");
  const now = new Date("2026-11-08T15:00:00Z");
  expect(closedUtcDay(now)).toEqual(end);
  for (const currency of ["usd", "jpy"]) {
    const [invoice] = await db.insert(invoices).values({ connectionId: connection.id, customerId: customer.id, stripeInvoiceId: `in_report_${currency}`,
      amountDue: 1000, amountRemaining: 500, amountPaid: 500, currency, status: "open", dueDate: start }).returning();
    await db.insert(paymentFacts).values({ orgId: org.id, invoiceId: invoice.id, connectionId: connection.id, sourceId: `inpay_${currency}`,
      kind: "stripe_payment", amount: 500, currency, occurredAt: start });
  }
  expect(await getRecoverySummary(org.id, start, end, now)).toMatchObject({ basis: "legacy", balanced: true });
  await db.insert(paymentLedgerCoverage).values({ orgId: org.id, connectionId: connection.id,
    credentialsFingerprint: recoveryCredentialFingerprint(connection), coveredThrough: end, lastCompleteAt: now });
  expect(await getRecoverySummary(org.id, start, end, now)).toMatchObject({ basis: "ledger", currencies: [
    { currency: "jpy", stripe: 500 }, { currency: "usd", stripe: 500 },
  ] });
  await db.update(paymentFacts).set({ amount: 490 }).where(eq(paymentFacts.currency, "jpy"));
  expect(await getRecoverySummary(org.id, start, end, now)).toMatchObject({ basis: "legacy", balanced: false, currencies: [
    { currency: "jpy", stripe: 490, gap: 10 }, { currency: "usd", stripe: 500, gap: 0 },
  ] });
});
