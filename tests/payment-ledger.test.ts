import { afterAll, beforeAll, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { customers, dunningEvents, dunningRules, emailDeliveries, externalPayments, invoices, orgs, paymentFacts, recoveryAttributions, stripeConnections, users } from "@/db/schema";
import { recordPaymentFacts } from "@/lib/receivables/payment-ledger";
import { createBillingTestDb, type BillingTestDb } from "./helpers/billing-db";

let fixture: BillingTestDb;
let scope: Parameters<typeof recordPaymentFacts>[1];
let actorId: string;
let otherInvoice: string;
const occurredAt = new Date(Date.now() - 86_400_000);

beforeAll(async () => {
  fixture = await createBillingTestDb();
  const email = "payment-ledger@example.com";
  const [user] = await db.insert(users).values({ email, emailNormalized: email }).returning();
  actorId = user.id;
  const [org] = await db.insert(orgs).values({ ownerUserId: actorId, name: "Ledger", brandName: "Ledger",
    replyToEmail: email, timezone: "UTC", createdAt: new Date(Date.now() - 30 * 86_400_000) }).returning();
  const [connection] = await db.insert(stripeConnections).values({ orgId: org.id, createdAt: new Date(Date.now() - 30 * 86_400_000) }).returning();
  const [customer] = await db.insert(customers).values({ connectionId: connection.id, email }).returning();
  const [first, second] = await db.insert(invoices).values(["in_ledger_primary", "in_ledger_secondary"].map((stripeInvoiceId) => ({
    connectionId: connection.id, customerId: customer.id, stripeInvoiceId, amountDue: 1000, amountRemaining: 400,
    dueDate: occurredAt, currency: "usd",
  }))).returning();
  otherInvoice = second.id;
  scope = { orgId: org.id, connectionId: connection.id, invoiceId: first.id, currency: "usd" };
}, 60_000);

afterAll(async () => fixture?.cleanup());

it("deduplicates replay, records changed attribution evidence and refuses an unfunded second allocation", async () => {
  const fact = { sourceId: "inpay_ledgerOne", kind: "stripe_payment", amount: 600, occurredAt,
    fundingId: "ch_funding", fundingAmount: 1000 } as const;
  for (let attempt = 0; attempt < 2; attempt++) {
    expect(await db.transaction((tx) => recordPaymentFacts(tx, scope, [fact], true))).toBe(true);
  }
  const [payment] = await db.select().from(paymentFacts).where(eq(paymentFacts.sourceId, fact.sourceId));
  expect(await db.select().from(recoveryAttributions).where(eq(recoveryAttributions.paymentFactId, payment.id)))
    .toMatchObject([{ current: true, revision: 1, attributionClass: "stripe_collected_without_oweline_touchpoint", confidence: "high" }]);
  expect(await db.transaction((tx) => recordPaymentFacts(tx, { ...scope, invoiceId: otherInvoice },
    [{ ...fact, sourceId: "inpay_ledgerTwo" }], true))).toBe(false);
  const [rejected] = await db.select().from(paymentFacts).where(eq(paymentFacts.sourceId, "inpay_ledgerTwo"));
  expect(rejected.active).toBe(false);
  expect(await db.transaction((tx) => recordPaymentFacts(tx, scope, [{ ...fact, amount: 550 }], true))).toBe(true);
  expect((await db.select().from(recoveryAttributions).where(eq(recoveryAttributions.paymentFactId, payment.id))).map(({ revision, current }) => ({ revision, current })))
    .toEqual(expect.arrayContaining([{ revision: 1, current: false }, { revision: 2, current: true }]));
});

it("backfills historical external receipts and removes the duplicate total once linked to a Stripe fact", async () => {
  const [external] = await db.insert(externalPayments).values({ ...scope, amount: 250, method: "bank_transfer",
    paidOn: occurredAt.toISOString().slice(0, 10), status: "verified", recordedBy: actorId, verifiedBy: actorId }).returning();
  await db.transaction((tx) => recordPaymentFacts(tx, scope, [], false));
  const active = and(eq(paymentFacts.externalPaymentId, external.id), eq(paymentFacts.active, true));
  expect(await db.select().from(paymentFacts).where(active)).toMatchObject([{ kind: "external_verified", amount: 250 }]);
  await db.update(externalPayments).set({ stripeInvoicePaymentId: "inpay_matched", stripeAmount: 250 }).where(eq(externalPayments.id, external.id));
  await db.transaction((tx) => recordPaymentFacts(tx, scope, [
    { sourceId: "inpay_matched", kind: "stripe_external", amount: 250, occurredAt, fundingId: "pr_matched", fundingAmount: 250 },
  ], true));
  expect(await db.select().from(paymentFacts).where(active)).toMatchObject([{ sourceId: "inpay_matched", amount: 250 }]);
});

it("links a confirmed pre-payment acceptance once and excludes post-payment or unknown sends", async () => {
  const [rule] = await db.insert(dunningRules).values({ orgId: scope.orgId, category: "soft", offsetDays: 3 }).returning();
  const [event] = await db.insert(dunningEvents).values({ invoiceId: scope.invoiceId, ruleId: rule.id }).returning();
  const stamp = (delta: number) => new Date(occurredAt.valueOf() + delta);
  const emails = await db.insert(emailDeliveries).values([
    { recipient: "sent@example.com", status: "delivered", acceptedAt: stamp(-60_000), deliveredAt: stamp(-30_000) },
    { recipient: "late@example.com", status: "delivered", acceptedAt: stamp(60_000), deliveredAt: stamp(75_000) },
    { recipient: "unknown@example.com", status: "unknown", unknownAt: stamp(-60_000), sentAt: stamp(-60_000) },
  ].map((item) => ({ ...item, eventId: event.id, orgId: scope.orgId, recipientNorm: item.recipient,
    idempotencyKey: `evidence:${item.recipient}` }))).returning();
  await db.transaction((tx) => recordPaymentFacts(tx, scope, [
    { sourceId: "inpay_touched", kind: "stripe_payment", amount: 100, occurredAt },
  ], false));
  const [fact] = await db.select().from(paymentFacts).where(eq(paymentFacts.sourceId, "inpay_touched"));
  const [attribution] = await db.select().from(recoveryAttributions).where(and(eq(recoveryAttributions.paymentFactId, fact.id), eq(recoveryAttributions.current, true)));
  expect(attribution).toMatchObject({ confidence: "medium", attributionClass: "oweline_followup_associated",
    evidence: { owelineDeliveryIds: [emails[0].id], ruleIds: [rule.id], paymentEvidenceComplete: false } });
});
