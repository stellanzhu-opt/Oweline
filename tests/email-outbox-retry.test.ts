import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { emailDeliveryAttempts, emailOutbox, emailProviderAccounts, orgs, users } from "@/db/schema";
import { sendEmail, TransportSendError } from "@/lib/email/send";
import { createBillingTestDb, type BillingTestDb } from "./helpers/billing-db";

const { dispatch, sender } = vi.hoisted(() => ({ dispatch: vi.fn(), sender: vi.fn() }));
vi.mock("@/lib/email/transport-router", () => ({ dispatchTransport: dispatch }));
vi.mock("@/lib/email/sending-identity", () => ({ resolveSenderIdentity: sender, buildFromHeader: () => "Billing <bill@example.com>" }));

let fixture: BillingTestDb;
let orgId: string;

beforeAll(async () => {
  fixture = await createBillingTestDb();
  vi.stubEnv("BUSINESS_SEND_ENABLED", "true");
  vi.stubEnv("RESEND_MODE", "mock");
  const [account] = await fixture.db.select().from(emailProviderAccounts)
    .where(eq(emailProviderAccounts.provider, "resend")).limit(1);
  const address = "mail-retry-owner@example.com";
  const [user] = await fixture.db.insert(users).values({ email: address, emailNormalized: address }).returning();
  const [org] = await fixture.db.insert(orgs).values({ ownerUserId: user.id,
    name: "Retry", brandName: "Retry", replyToEmail: address }).returning();
  orgId = org.id;
  sender.mockResolvedValue({ ok: true, identity: {
    transportKind: "managed_esp", provider: "resend", source: "platform", providerAccountId: account.id,
    fromEmail: "bill@example.com", fromName: "Billing", replyToEmail: address, identityRevision: 1,
    domainId: null, connectionId: null, transportConnectionId: null, credentialVersion: null,
  } });
}, 60_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await fixture?.cleanup();
});

it("honors provider backoff, accepts a reapproved snapshot on the same receipt, and never reclaims delivered mail", async () => {
  const retryAt = new Date(Date.now() + 60_000);
  dispatch.mockRejectedValueOnce(new TransportSendError("definitely_rejected", "rate_limited", retryAt))
    .mockResolvedValue({ state: "accepted", status: "sent", via: "outbox" });
  const request = {
    orgId, to: "buyer@example.com", subject: "First", html: "First",
    idempotencyKey: "retry-receipt", countAgainstBudget: false,
  };
  await expect(sendEmail(request)).rejects.toMatchObject({ code: "rate_limited" });
  await expect(sendEmail(request)).rejects.toMatchObject({ code: "delivery_retry_deferred", retryAt });
  expect(dispatch).toHaveBeenCalledTimes(1);
  const [old] = await fixture.db.select().from(emailOutbox).where(eq(emailOutbox.idempotencyKey, request.idempotencyKey));
  await fixture.db.update(emailDeliveryAttempts).set({ retryAt: new Date(0) }).where(eq(emailDeliveryAttempts.outboxId, old.id));
  await expect(sendEmail({ ...request, html: "Changed" })).rejects.toThrow("Idempotency snapshot collision");
  const result = await sendEmail({ ...request, html: "Changed", beforeDispatch: async () => {} });
  expect(result.id).toBe(old.id);
  expect(dispatch.mock.calls[0][0].idempotencyKey).not.toBe(dispatch.mock.calls[1][0].idempotencyKey);
  await fixture.db.update(emailOutbox).set({ status: "delivered" }).where(eq(emailOutbox.id, old.id));
  await expect(sendEmail(request)).resolves.toMatchObject({ id: old.id, status: "skipped", state: "accepted" });
  expect(dispatch).toHaveBeenCalledTimes(2);
});
