import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { customers, invoices, orgs, receivableCaseEvents, stripeConnections, users } from "@/db/schema";
import { listExternalPayments, mutateExternalPayment, type ExternalPaymentChange } from "@/lib/receivables/external-payments";
import { caseHoldReasons } from "@/lib/dunning/case-hold";
import { recoveryCredentialFingerprint } from "@/lib/stripe/recovery-links";
import { createBillingTestDb, type BillingTestDb } from "./helpers/billing-db";

const evidence = vi.hoisted(() => vi.fn());
vi.mock("@/lib/stripe/external-payment-evidence", () => ({ readExternalStripeEvidence: evidence }));

let fixture: BillingTestDb;
let scope: { orgId: string; invoiceId: string; actorId: string };
let anotherInvoice: string;
let connection: typeof stripeConnections.$inferSelect;

beforeAll(async () => {
  fixture = await createBillingTestDb();
  const email = "external-payment@example.com";
  const [actor] = await db.insert(users).values({ email, emailNormalized: email }).returning();
  const [org] = await db.insert(orgs).values({ ownerUserId: actor.id, name: "External", brandName: "External", replyToEmail: email }).returning();
  [connection] = await db.insert(stripeConnections).values({ orgId: org.id, stripeAccountId: "acct_external", status: "active" }).returning();
  const [customer] = await db.insert(customers).values({ connectionId: connection.id, email }).returning();
  const [invoice, other] = await db.insert(invoices).values(["in_external", "in_external_other"].map((stripeInvoiceId) => ({
    stripeInvoiceId, connectionId: connection.id, customerId: customer.id, amountDue: 1000, amountRemaining: 1000,
    currency: "usd", status: "open", dueDate: new Date(),
  }))).returning();
  scope = { orgId: org.id, invoiceId: invoice.id, actorId: actor.id };
  anotherInvoice = other.id;
}, 60_000);

afterAll(async () => fixture?.cleanup());

function report(reference: string): ExternalPaymentChange {
  return { type: "report", amount: 400, paidOn: "2026-01-01", method: "bank_transfer", reference };
}

it("deduplicates retries and references and scopes verification to the tenant and invoice", async () => {
  const input = { ...scope, requestKey: "transfer-001", change: report(" Bank  ABC ") };
  expect((await Promise.all([mutateExternalPayment(input), mutateExternalPayment(input)])).sort()).toEqual(["applied", "duplicate"]);
  expect(await mutateExternalPayment({ ...input, invoiceId: anotherInvoice, requestKey: "transfer-002", change: report("bank abc") })).toBe("conflict");
  expect(await mutateExternalPayment({ ...input, actorId: "00000000-0000-4000-8000-000000000041" })).toBe("not_found");
  const rows = await listExternalPayments(scope.orgId, scope.invoiceId);
  expect(rows).toMatchObject([{ amount: 400, currency: "usd", status: "reported" }]);
  expect(await caseHoldReasons(db, scope.invoiceId)).toEqual(["external_payment_pending"]);
});

it("retains other holds and claims each remote payment at most once", async () => {
  expect(await mutateExternalPayment({ ...scope, requestKey: "transfer-003", change: report("BANK-DEF") })).toBe("applied");
  const rows = await listExternalPayments(scope.orgId, scope.invoiceId);
  for (const row of rows) {
    expect(await mutateExternalPayment({ ...scope, requestKey: `review-${row.id}`, change: { type: "start_review", id: row.id, version: 0 } })).toBe("applied");
    expect(await mutateExternalPayment({ ...scope, requestKey: `verify-${row.id}`, change: { type: "verify", id: row.id, version: 1, reason: "Bank proof reviewed" } })).toBe("applied");
  }
  evidence.mockResolvedValue({ status: "available", credentialFingerprint: recoveryCredentialFingerprint(connection), projectionVersion: 0,
    invoiceSnapshot: { status: "open", amountPaid: 400, amountRemaining: 600 },
    candidates: [{ id: "inpay_001", amount: 400, currency: "usd", paidAt: new Date(), kind: "payment_record" }] });
  expect(await mutateExternalPayment({ ...scope, requestKey: "match-stale", change: {
    type: "match", id: rows[0].id, version: 2, reason: "Exact payment confirmed", stripeInvoicePaymentId: "inpay_001",
  } })).toBe("stripe_unconfirmed");
  expect(await caseHoldReasons(db, scope.invoiceId)).toEqual(["external_payment_pending"]);
  await db.update(invoices).set({ amountPaid: 400, amountRemaining: 600 }).where(eq(invoices.id, scope.invoiceId));
  const matched = await Promise.all(rows.map(({ id }) => mutateExternalPayment({
    ...scope, requestKey: `match-${id}`, change: { type: "match", id, version: 2, reason: "Exact payment confirmed",
      stripeInvoicePaymentId: "inpay_001" },
  })));
  expect(matched.sort()).toEqual(["applied", "conflict"]);
  expect(await caseHoldReasons(db, scope.invoiceId)).toEqual(["external_payment_pending"]);
  const current = await listExternalPayments(scope.orgId, scope.invoiceId);
  const unmatched = current.find((row) => !row.stripeInvoicePaymentId)!;
  expect(await mutateExternalPayment({ ...scope, requestKey: "revoke-001", change: { type: "revoke", id: unmatched.id,
    version: unmatched.version, reason: "Duplicate evidence" } })).toBe("applied");
  expect(await caseHoldReasons(db, scope.invoiceId)).toEqual([]);
  expect(await db.select().from(receivableCaseEvents).where(and(eq(receivableCaseEvents.invoiceId, scope.invoiceId),
    eq(receivableCaseEvents.eventType, "external_payment_reconciled")))).toHaveLength(1);
  expect(await db.select().from(invoices).where(eq(invoices.id, scope.invoiceId))).toMatchObject([{ amountPaid: 400, amountRemaining: 600 }]);
});
