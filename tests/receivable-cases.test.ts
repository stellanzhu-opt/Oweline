import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { db } from "@/db";
import { customers, invoices, orgs, stripeConnections, users } from "@/db/schema";
import { caseHoldReasons, getCaseState, mutateCase, runDuePromiseChecks } from "@/lib/receivables/cases";
import { createBillingTestDb, type BillingTestDb } from "./helpers/billing-db";
import { listReceivableTasks, mutateReceivableTask } from "@/lib/receivables/tasks";
import { reconcileCaseFromProjection } from "@/lib/receivables/cases";

const remote = vi.hoisted(() => vi.fn());
vi.mock("@/lib/stripe/provider", () => ({
  getProviderForConnection: async () => ({ getInvoiceStatus: remote }),
}));

let fixture: BillingTestDb;
let orgId: string;
let invoiceId: string;
let actorId: string;

beforeAll(async () => {
  fixture = await createBillingTestDb();
  const [user] = await db.insert(users).values({ email: "cases@example.com", emailNormalized: "cases@example.com" }).returning();
  actorId = user.id;
  const [org] = await db.insert(orgs).values({
    ownerUserId: actorId, name: "Cases", brandName: "Cases", replyToEmail: user.email, timezone: "America/New_York",
  }).returning();
  orgId = org.id;
  const [connection] = await db.insert(stripeConnections).values({ orgId, stripeAccountId: "acct_cases", status: "active" }).returning();
  const [customer] = await db.insert(customers).values({ connectionId: connection.id, email: user.email }).returning();
  const [invoice] = await db.insert(invoices).values({
    connectionId: connection.id, customerId: customer.id, stripeInvoiceId: "in_cases",
    amountDue: 1000, amountRemaining: 1000, amountPaid: 0, currency: "usd", status: "open", dueDate: new Date(),
  }).returning();
  invoiceId = invoice.id;
  vi.stubEnv("RECEIVABLES_CASE_WORKFLOW_ORGS", orgId);
  vi.stubEnv("RECEIVABLES_CASE_WORKER_ENABLED", "1");
}, 60_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await fixture?.cleanup();
});

it("scopes ownership, rejects stale edits, and closes snoozed tasks on payment", async () => {
  const scope = { orgId, invoiceId, actorId };
  const future = new Date(Date.now() + 3_600_000);
  const create = { ...scope, key: "manual-01", operation: "create" as const, title: "Confirm balance", date: future };
  expect(await mutateReceivableTask({ ...create, actorId: orgId })).toBe("not_found");
  expect((await Promise.all([mutateReceivableTask(create), mutateReceivableTask(create)])).sort()).toEqual(["applied", "duplicate"]);
  const { task } = (await listReceivableTasks(orgId)).find(({ task }) => task.title === create.title)!;
  const current = { ...scope, id: task.id };
  expect(await mutateReceivableTask({ ...current, key: "claim-01", version: 0, operation: "claim" })).toBe("applied");
  expect(await mutateReceivableTask({ ...current, key: "delay-01", version: 0, operation: "snooze", date: future })).toBe("conflict");
  expect(await mutateReceivableTask({ ...current, key: "delay-02", version: 1, operation: "snooze", date: future })).toBe("applied");
  expect((await listReceivableTasks(orgId, "snoozed")).map(({ task }) => task.id)).toContain(task.id);
  expect(await listReceivableTasks(actorId, "snoozed")).toEqual([]);
  await db.transaction((tx) => reconcileCaseFromProjection(tx, { invoiceId, status: "paid", amountPaid: 1000, checkedAt: new Date() }));
  expect((await listReceivableTasks(orgId, "completed")).find(({ task: row }) => row.id === task.id)?.task)
    .toMatchObject({ assignedTo: actorId, snoozedUntil: null, completedAt: expect.any(Date) });
});

it("preserves independent holds, waits for Stripe evidence, and creates one broken followup on concurrent due checks", async () => {
  const base = { orgId, invoiceId, actorId };
  const create = { ...base, requestKey: "create-promise-01", change: {
    type: "create_promise" as const, dueDate: "2025-03-09", amount: 300, source: "phone",
  } };
  const created = await Promise.all([mutateCase(create), mutateCase(create)]);
  expect(created.sort()).toEqual(["applied", "duplicate"]);
  const { cases } = await getCaseState(orgId, invoiceId);
  expect(cases[0].dueAt?.toISOString()).toBe("2025-03-10T04:00:00.000Z");
  expect(await mutateCase({ ...base, requestKey: "open-dispute-01", change: { type: "open_dispute", reason: "amount" } })).toBe("applied");
  const dispute = (await getCaseState(orgId, invoiceId)).cases.find((row) => row.kind === "dispute")!;
  expect(await mutateCase({ ...base, version: dispute.version + 1, requestKey: "resolve-stale-01",
    change: { type: "resolve_dispute", caseId: dispute.id, reason: "reviewed" } })).toBe("conflict");
  expect(await mutateCase({ ...base, version: dispute.version, requestKey: "resolve-valid-01",
    change: { type: "resolve_dispute", caseId: dispute.id, reason: "reviewed" } })).toBe("applied");
  expect(await caseHoldReasons(db, invoiceId)).toEqual(["promise_pending"]);
  remote.mockRejectedValueOnce(new Error("test"));
  expect(await runDuePromiseChecks()).toEqual({ checked: 0, deferred: 1 });
  expect(await caseHoldReasons(db, invoiceId)).toEqual(["promise_pending"]);
  remote.mockResolvedValueOnce({ status: "open", current: { amountPaid: 120, currency: "usd", stripePaymentContext: {} } });
  await Promise.all([runDuePromiseChecks(new Date(Date.now() + 11 * 60_000)), runDuePromiseChecks(new Date(Date.now() + 11 * 60_000))]);
  const state = await getCaseState(orgId, invoiceId);
  expect(state.events.filter((event) => event.eventType === "promise_broken")).toHaveLength(1);
  expect(state.tasks.filter((task) => task.taskType === "broken_promise_followup")).toHaveLength(1);
  expect(await caseHoldReasons(db, invoiceId)).toEqual([]);
});
