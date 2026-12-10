import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { invoices, receivableReviews } from "@/db/schema";
import { createBillingTestDb, type BillingTestDb } from "./helpers/billing-db";

const database = vi.hoisted(() => ({ current: undefined as BillingTestDb["db"] | undefined }));
vi.mock("@/db", () => ({ get db() { return database.current; } }));
import { diagnoseStripeInvoice } from "@/lib/stripe/diagnosis";
import { findCase, listCases, summarizeCases } from "@/lib/receivables/workbench";
import { getCopilotCustomerActivity, getCopilotCustomerSummary } from "@/lib/copilot/customer-summary";

let harness: BillingTestDb;
const org = "00000000-0000-0000-0000-000000000001";
const other = "00000000-0000-0000-0000-000000000002";
const invoice = "00000000-0000-0000-0000-000000000011";
const now = new Date("2026-12-07T15:30:00Z");

beforeAll(async () => {
  harness = await createBillingTestDb();
  database.current = harness.db;
  const fixtures = `
    insert into users (id, email, email_normalized) values
      ('00000000-0000-0000-0000-000000000101', 'one@example.com', 'one@example.com'),
      ('00000000-0000-0000-0000-000000000102', 'two@example.com', 'two@example.com');
    insert into orgs (id, name, brand_name, reply_to_email, owner_user_id) values
      ('${org}', 'One', 'One', 'one@example.com', '00000000-0000-0000-0000-000000000101'),
      ('${other}', 'Two', 'Two', 'two@example.com', '00000000-0000-0000-0000-000000000102');
    insert into stripe_connections (id, org_id, status)
      values ('00000000-0000-0000-0000-000000000021', '${org}', 'active');
    insert into customers (id, connection_id, email)
      values ('00000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-000000000021', 'test@example.com');
    insert into invoices (id, connection_id, customer_id, stripe_invoice_id, amount_due, amount_remaining, currency, status, due_date, stripe_payment_context)
      values ('${invoice}', '00000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000031',
        'in_f1', 200, 125, 'jpy', 'open', '2026-12-07T00:00:00Z',
        '{"paymentIntentStatus":"requires_action","attemptCount":3}');
  `;
  for (const statement of fixtures.split(";").filter((item) => item.trim())) {
    await harness.db.execute(sql.raw(statement));
  }
}, 30_000);

afterAll(async () => { await harness?.cleanup(); });

it("filters and ranks a partially paid authentication case before pagination without crossing tenants", async () => {
  const rows = await listCases(org, now, "Asia/Shanghai", { state: "waiting_customer", currency: "jpy", page: 1 });
  expect(rows).toMatchObject([{ id: invoice, action: "authenticate", amount_remaining: 125, age: 0 }]);
  expect(await summarizeCases(org, now, "Asia/Shanghai")).toMatchObject([{ currency: "jpy", balance: "125", count: 1 }]);
  expect(await findCase(other, invoice, now, "Asia/Shanghai")).toBeNull();
});

it("keeps a disputed invoice out of the waiting and regular attention groups", async () => {
  await harness.db.update(invoices).set({ disputeOpen: true }).where(eq(invoices.id, invoice));
  expect(await listCases(org, now, "Asia/Shanghai", { state: "waiting_customer", page: 1 })).toEqual([]);
  expect(await findCase(org, invoice, now, "Asia/Shanghai")).toMatchObject({ state: "disputed_hold", action: "hold_dispute" });
});
it("scopes Copilot balances and customer activity to the invoice organization", async () => {
  await harness.db.execute(sql`insert into call_outcomes (invoice_id, outcome, note) values (${invoice}, 'connected', 'Private note')`);
  expect(await getCopilotCustomerSummary(org, invoice, now)).toMatchObject([
    { currency: "jpy", outstanding: "125", open: 1, overdue: 1 },
  ]);
  expect(await getCopilotCustomerActivity(org, invoice)).toMatchObject([{ label: "call_connected" }]);
  expect(JSON.stringify(await getCopilotCustomerActivity(org, invoice))).not.toContain("Private note");
  expect(await getCopilotCustomerSummary(other, invoice, now)).toEqual([]);
  expect(await getCopilotCustomerActivity(other, invoice)).toEqual([]);
});
it("coalesces simultaneous review inserts and expires the review when the projection changes", async () => {
  await Promise.all(Array.from({ length: 2 }, () => harness.db.insert(receivableReviews)
    .values({ orgId: org, invoiceId: invoice, projectionVersion: 0 }).onConflictDoNothing()));
  expect(await harness.db.select().from(receivableReviews).where(eq(receivableReviews.invoiceId, invoice))).toHaveLength(1);
  expect((await findCase(org, invoice, now, "UTC"))?.reviewed_at).toBeTruthy();
  await harness.db.update(invoices).set({ stripeProjectionVersion: 1 }).where(eq(invoices.id, invoice));
  expect((await findCase(org, invoice, now, "UTC"))?.reviewed_at).toBeNull();
});

it("keeps retry eligibility aligned with diagnosis and suppresses terminal debt", async () => {
  const context = { declineCode: "insufficient_funds", attemptCount: 2, nextPaymentAttempt: now.getTime() / 1000 + 7200,
    collectionMethod: "charge_automatically", paymentIntentStatus: "requires_payment_method", hasPaymentMethod: true,
    paymentMethodType: "card", paymentMethodCountry: "US" };
  await harness.db.update(invoices).set({ disputeOpen: false, stripePaymentContext: context }).where(eq(invoices.id, invoice));
  expect(diagnoseStripeInvoice({ status: "open", amountRemaining: 125, stripePaymentContext: context, now }).kind).toBe("wait_retry");
  expect(await findCase(org, invoice, now, "Asia/Shanghai")).toMatchObject({ state: "waiting_stripe", action: "wait_retry" });
  await harness.db.update(invoices).set({ status: "paid", amountRemaining: 0, paidAt: now }).where(eq(invoices.id, invoice));
  expect(await findCase(org, invoice, now, "Asia/Shanghai")).toMatchObject({ state: "resolved", action: "resolve_paid" });
  expect(await summarizeCases(org, now, "Asia/Shanghai")).toMatchObject([{ currency: "jpy", balance: "0", paid: 1 }]);
});
