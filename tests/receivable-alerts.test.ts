import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { customers, invoices, notificationChannels, orgs, paymentFailures, receivableAlertDeliveries, receivableAlertScanState, receivableAlerts, stripeConnections, users } from "@/db/schema";
import { agingAlertBand, localAlertDay, runReceivableAlerts } from "@/lib/receivables/alerts";
import { createBillingTestDb, type BillingTestDb } from "./helpers/billing-db";

const send = vi.hoisted(() => vi.fn());
vi.mock("@/lib/notify/dispatch", () => ({ notifyInternalTarget: send }));
vi.mock("@/lib/plans/plan", () => ({ getOrgTier: async () => ({ tier: { features: { notifications: true }, slackNotifications: false } }) }));
vi.mock("@/lib/ops-switches", () => ({ businessSendEnabled: () => true }));

let fixture: BillingTestDb;
let orgId: string;
let invoiceId: string;
const now = new Date();

beforeAll(async () => {
  fixture = await createBillingTestDb();
  const [owner] = await db.insert(users).values({ email: "alerts@example.com", emailNormalized: "alerts@example.com" }).returning();
  const [org] = await db.insert(orgs).values({ name: "Alert organization", ownerUserId: owner.id, replyToEmail: owner.email,
    brandName: "Alerts", receivableAlertPreferences: { categories: ["aging"], channels: { aging: ["email", "slack"] } } }).returning();
  orgId = org.id;
  const [connection] = await db.insert(stripeConnections).values({ orgId, status: "active" }).returning();
  const [customer] = await db.insert(customers).values({ connectionId: connection.id, email: "customer@example.com" }).returning();
  const [invoice] = await db.insert(invoices).values({ connectionId: connection.id, customerId: customer.id,
    status: "open", stripeInvoiceId: "in_alerts", amountDue: 5000, amountRemaining: 5000,
    dueDate: new Date(now.getTime() - 5 * 86_400_000) }).returning();
  invoiceId = invoice.id;
  await db.insert(notificationChannels).values([
    { orgId, channel: "email", target: owner.email },
    { orgId, channel: "slack", target: "https://hooks.slack.com/services/sample" },
  ]);
  vi.stubEnv("RECEIVABLES_ALERT_WORKER_ENABLED", "1");
  vi.stubEnv("RECEIVABLES_ALERT_ORGS", orgId);
}, 60_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await fixture?.cleanup();
});

it("uses organization calendar dates and configurable age thresholds", () => {
  const instant = new Date("2026-03-09T02:00:00Z");
  expect(localAlertDay(instant, "America/New_York")).toBe("2026-03-08");
  expect(localAlertDay(instant, "Asia/Shanghai")).toBe("2026-03-09");
  expect(agingAlertBand(30)).toBe(15);
  expect(agingAlertBand(30, [17, 4, 42])).toBe(17);
});

it("deduplicates parallel workers, retains unknown handoff, and suppresses paid invoices", async () => {
  send.mockResolvedValue("unknown");
  await Promise.all([runReceivableAlerts(now), runReceivableAlerts(now)]);
  await runReceivableAlerts(now);
  expect(await db.select().from(receivableAlerts)).toHaveLength(1);
  expect((await db.select().from(receivableAlertDeliveries)).map(({ status }) => status)).toEqual(["unknown"]);
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ channel: "email", target: "alerts@example.com" }));
  await db.update(receivableAlertDeliveries).set({ status: "pending" });
  await db.update(invoices).set({ status: "paid", amountRemaining: 0 }).where(eq(invoices.id, invoiceId));
  await runReceivableAlerts(now);
  expect((await db.select().from(receivableAlertDeliveries)).map(({ status }) => status)).toEqual(["cancelled"]);
  expect(send).toHaveBeenCalledTimes(1);
});

it("revalidates a queued target by invoice even when that invoice is outside the current scan page", async () => {
  const [org] = await db.select().from(orgs).where(eq(orgs.id, orgId));
  const [invoice] = await db.update(invoices).set({ status: "open", amountRemaining: 5000 })
    .where(eq(invoices.id, invoiceId)).returning();
  await db.insert(receivableAlertScanState).values({ key: `${orgId}:invoices`, orgId, cursor: invoiceId });
  const day = localAlertDay(invoice.dueDate, org.timezone);
  const [alert] = await db.update(receivableAlerts).set({ resolvedAt: null, key: `aging:${invoiceId}:${day}:1` })
    .where(eq(receivableAlerts.orgId, orgId)).returning();
  await db.update(receivableAlertDeliveries).set({ status: "pending" });
  send.mockResolvedValue("sent");
  expect((await runReceivableAlerts(now)).sent).toBe(1);
  expect((await db.select().from(receivableAlertDeliveries)).find((row) => row.alertId === alert.id)?.status).toBe("sent");
  expect((await db.select().from(receivableAlertScanState)).find((row) => row.key === `${orgId}:invoices`)?.cursor).toBeNull();
});

it("detects a customer incident across the persisted invoice cursor", async () => {
  const [previous] = await db.select().from(invoices).where(eq(invoices.id, invoiceId));
  const siblingId = "ffffffff-ffff-4fff-bfff-ffffffffffff";
  await db.insert(invoices).values({
    id: siblingId, connectionId: previous.connectionId, customerId: previous.customerId,
    dueDate: previous.dueDate, status: "open", stripeInvoiceId: "in_alerts_sibling", amountDue: 100, amountRemaining: 100,
  });
  await db.insert(paymentFailures).values([invoiceId, siblingId].map((id) => ({
    connectionId: previous.connectionId, invoiceId: id, failureCategory: "unknown" as const, occurredAt: now,
  })));
  await db.update(orgs).set({ receivableAlertPreferences: { categories: ["payment"], channels: { payment: ["email"] } } })
    .where(eq(orgs.id, orgId));
  await db.update(receivableAlertScanState).set({ cursor: invoiceId }).where(eq(receivableAlertScanState.key, `${orgId}:invoices`));
  const [before] = await db.select().from(receivableAlerts).where(eq(receivableAlerts.key, `payment:multiple:${previous.customerId}`));
  expect(before).toBeUndefined();
  await runReceivableAlerts(now);
  const [alert] = await db.select().from(receivableAlerts).where(eq(receivableAlerts.key, `payment:multiple:${previous.customerId}`));
  expect(alert).toBeDefined();
  expect((await db.select().from(receivableAlertDeliveries)).find((row) => row.alertId === alert.id)?.status).toBe("sent");
});
