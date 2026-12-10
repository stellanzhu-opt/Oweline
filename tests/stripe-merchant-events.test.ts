import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import Stripe from "stripe";
import { NextRequest } from "next/server";
import { orgs, stripeConnections, stripeEvents, users } from "@/db/schema";
import { acceptStripeMerchantEvent, processStripeMerchantEvent } from "@/lib/stripe/merchant-events";
import { encryptCredential } from "@/lib/stripe/byo-key";
import { POST as sharedWebhook } from "@/app/api/webhooks/stripe/connect/route";
import { POST as byoWebhook } from "@/app/api/webhooks/stripe/connect/[connectionId]/route";
import { createBillingTestDb, type BillingTestDb } from "./helpers/billing-db";

const stripe = vi.hoisted(() => ({ refresh: vi.fn(), deferred: vi.fn() }));
vi.mock("@/lib/stripe/live", () => ({ refreshStripeInvoice: stripe.refresh }));
vi.mock("next/server", async importOriginal => ({
  ...await importOriginal<typeof import("next/server")>(), after: stripe.deferred,
}));

describe("durable Stripe merchant events", () => {
  let fixture: BillingTestDb;
  let connection: typeof stripeConnections.$inferSelect;
  beforeAll(async () => {
    vi.stubEnv("STRIPE_EXPECT_LIVEMODE", "false");
    vi.stubEnv("STRIPE_MODE", "live");
    vi.stubEnv("STRIPE_MERCHANT_EVENTS_ENABLED", "true");
    vi.stubEnv("STRIPE_CONNECT_WEBHOOK_SECRET", "whsec_shared_test_fixture");
    vi.stubEnv("ENCRYPTION_KEY", "stripe-merchant-events-encryption-test-key");
    fixture = await createBillingTestDb();
    const [user] = await fixture.db.insert(users).values({
      email: "events@example.com", emailNormalized: "events@example.com",
    }).returning();
    const [org] = await fixture.db.insert(orgs).values({
      ownerUserId: user.id, name: "Events", brandName: "Events", replyToEmail: user.email,
    }).returning();
    [connection] = await fixture.db.insert(stripeConnections).values({
      orgId: org.id, status: "active", stripeAccountId: "acct_events", scope: "read_only",
    }).returning();
  }, 60_000);
  afterAll(async () => {
    vi.unstubAllEnvs();
    await fixture?.cleanup();
  });

  function event(id: string, account = "acct_events") {
    return {
      id, account, type: "invoice.paid", livemode: false,
      apiVersion: "2026-09-30.endive", created: 1_780_000_000,
      data: { object: { id: "in_1", customer_email: "never-store@example.com" } },
    };
  }

  async function ledger(eventId: string) {
    const [record] = await fixture.db.select().from(stripeEvents).where(eq(stripeEvents.eventId, eventId));
    return record;
  }

  it("persists only object identity, accepts duplicates and rejects the wrong account", async () => {
    await expect(acceptStripeMerchantEvent(connection, event("evt_persisted"))).resolves.toMatchObject({ state: "queued" });
    await expect(acceptStripeMerchantEvent(connection, event("evt_persisted"))).resolves.toMatchObject({ state: "duplicate" });
    await expect(acceptStripeMerchantEvent(connection, event("evt_wrong", "acct_unauthorized"))).resolves.toMatchObject({ state: "mismatch" });
    expect(await ledger("evt_wrong")).toBeUndefined();
    const record = await ledger("evt_persisted");
    expect(record).toMatchObject({ objectId: "in_1", apiVersion: "2026-09-30.endive", connectionId: connection.id });
    expect(JSON.stringify(record)).not.toContain("never-store@example.com");
  });

  it("keeps a retryable event after failure and lets one worker process it", async () => {
    await acceptStripeMerchantEvent(connection, event("evt_retry"));
    const record = await ledger("evt_retry");
    stripe.refresh.mockReset().mockRejectedValueOnce(new Error("raw secret must not persist"));
    await expect(processStripeMerchantEvent(record.id)).resolves.toBe("failed");
    expect(await ledger("evt_retry")).toMatchObject({ attempts: 1, processedAt: null, lastError: "refresh_failed" });
    await fixture.db.update(stripeEvents).set({ nextAttemptAt: new Date(0) }).where(eq(stripeEvents.id, record.id));
    stripe.refresh.mockImplementationOnce(async (_connection, _invoice, options) =>
      options.commit(async () => ({ state: "synced" })));
    const results = await Promise.all([processStripeMerchantEvent(record.id), processStripeMerchantEvent(record.id)]);
    expect(results.sort()).toEqual(["ignored", "processed"]);
    expect(await ledger("evt_retry")).toMatchObject({ attempts: 2, lastError: null, nextAttemptAt: null });
  });

  it("rejects an expired worker after a later worker owns the lease", async () => {
    await acceptStripeMerchantEvent(connection, event("evt_stale_lease"));
    const record = await ledger("evt_stale_lease");
    let start!: () => void;
    const started = new Promise<void>(resolve => { start = resolve; });
    let resume!: () => void;
    const resumed = new Promise<void>(resolve => { resume = resolve; });
    const staleTransaction = vi.fn(async () => ({ state: "synced" }));
    stripe.refresh.mockReset().mockImplementationOnce(async (_connection, _invoice, options) => {
      start();
      await resumed;
      return options.commit(staleTransaction);
    }).mockImplementationOnce(async (_connection, _invoice, options) =>
      options.commit(async () => ({ state: "synced" })));
    const stale = processStripeMerchantEvent(record.id);
    await started;
    await fixture.db.update(stripeEvents).set({ leaseExpiresAt: new Date(0) })
      .where(and(eq(stripeEvents.id, record.id), eq(stripeEvents.attempts, 1)));
    await expect(processStripeMerchantEvent(record.id)).resolves.toBe("processed");
    resume();
    await expect(stale).resolves.toBe("ignored");
    expect(staleTransaction).not.toHaveBeenCalled();
  });

  it("acknowledges a correctly signed Connect delivery only after persisting it", async () => {
    const path = "http://localhost/api/webhooks/stripe/connect";
    const payload = JSON.stringify({ ...event("evt_signed"), api_version: "2026-09-30.endive" });
    const request = (secret: string) => new NextRequest(path, {
      method: "POST", body: payload,
      headers: { "stripe-signature": Stripe.webhooks.generateTestHeaderString({ payload, secret }) },
    });
    expect((await sharedWebhook(request("whsec_wrong"))).status).toBe(400);
    expect(await ledger("evt_signed")).toBeUndefined();
    const unavailable = vi.spyOn(fixture.db, "transaction").mockRejectedValueOnce(new Error("storage unavailable"));
    expect((await sharedWebhook(request("whsec_shared_test_fixture"))).status).toBe(503);
    expect(await ledger("evt_signed")).toBeUndefined();
    unavailable.mockRestore();
    expect((await sharedWebhook(request("whsec_shared_test_fixture"))).status).toBe(200);
    expect(await ledger("evt_signed")).toMatchObject({ processedAt: null, objectId: "in_1" });
    expect(stripe.deferred).toHaveBeenCalledTimes(1);
    vi.stubEnv("STRIPE_MERCHANT_EVENTS_ENABLED", "false");
    try {
      stripe.refresh.mockReset().mockImplementationOnce(async (_connection, _invoice, options) =>
        options.commit(async () => ({ state: "synced" })));
      expect((await sharedWebhook(request("whsec_shared_test_fixture"))).status).toBe(200);
      expect(await ledger("evt_signed")).toMatchObject({ processedAt: expect.any(Date), attempts: 1 });
      expect((await sharedWebhook(request("whsec_shared_test_fixture"))).status).toBe(200);
      expect(stripe.refresh).toHaveBeenCalledTimes(1);
    } finally {
      vi.stubEnv("STRIPE_MERCHANT_EVENTS_ENABLED", "true");
    }
  });

  it("binds a BYO delivery without an event account to its signed endpoint", async () => {
    const secret = "whsec_byo_test_fixture";
    await fixture.db.update(stripeConnections).set({
      webhookSecretEncrypted: encryptCredential(secret, connection.orgId),
      scope: "restricted_key:invoices_read",
    }).where(eq(stripeConnections.id, connection.id));
    const payload = JSON.stringify({
      ...event("evt_byo"), account: undefined, api_version: "2026-09-30.endive",
    });
    const request = new NextRequest(`http://localhost/api/webhooks/stripe/connect/${connection.id}`, {
      method: "POST", body: payload,
      headers: { "stripe-signature": Stripe.webhooks.generateTestHeaderString({ payload, secret }) },
    });
    expect((await byoWebhook(request, { params: Promise.resolve({ connectionId: connection.id }) })).status).toBe(200);
    expect(await ledger("evt_byo")).toMatchObject({
      connectionId: connection.id, accountId: connection.stripeAccountId,
    });
  });

  it("discards a queued observation after the authenticated connection changes", async () => {
    const [current] = await fixture.db.select().from(stripeConnections).where(eq(stripeConnections.id, connection.id));
    await acceptStripeMerchantEvent(current, event("evt_rotated"));
    const record = await ledger("evt_rotated");
    await fixture.db.update(stripeConnections).set({ accessTokenEncrypted: "new-credential" })
      .where(eq(stripeConnections.id, connection.id));
    stripe.refresh.mockClear();
    expect(await processStripeMerchantEvent(record.id)).toBe("processed");
    expect(await ledger("evt_rotated")).toMatchObject({ lastError: "connection_or_mode_changed" });
    expect(stripe.refresh).not.toHaveBeenCalled();
  });
});
