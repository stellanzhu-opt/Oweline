import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import { Webhook } from "svix";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { db } from "@/db";
import { POST } from "@/app/api/webhooks/resend/route";
import { customers, dunningEvents, dunningRules, emailDeliveries, emailOutbox, emailProviderAccounts,
  invoices, orgs, receivablesProductEvents, stripeConnections, suppressionList, users } from "@/db/schema";
import { createBillingTestDb, type BillingTestDb } from "./helpers/billing-db";

vi.mock("@/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/db")>(),
  getReadyDb: vi.fn(),
}));

let fixture: BillingTestDb;
beforeAll(async () => { fixture = await createBillingTestDb(); }, 60_000);
afterAll(async () => { await fixture?.cleanup(); });

it("serializes signed mixed-status replays and retains one delivery timestamp and the complaint hold", async () => {
  const secret = `whsec_${randomBytes(32).toString("base64")}`;
  const signature = new Webhook(secret);
  const originalMode = process.env.RESEND_MODE;
  const originalSecret = process.env.RESEND_WEBHOOK_SECRET;
  process.env.RESEND_MODE = "live";
  process.env.RESEND_WEBHOOK_SECRET = secret;
  const now = new Date(Math.floor(Date.now() / 1000) * 1000);
  const email = "replay@example.com";
  const messageId = "resend-replay-message";
  const send = (id: string, type: string, offset: number, tampered = false) => {
    const body = JSON.stringify({ type, created_at: new Date(now.getTime() - offset).toISOString(), data: { email_id: messageId } });
    return POST(new NextRequest("http://localhost/api/webhooks/resend", {
      method: "POST", body: tampered ? `${body} ` : body, headers: { "svix-id": id, "svix-timestamp": String(now.getTime() / 1000),
        "svix-signature": signature.sign(id, now, body) },
    }));
  };
  try {
    const [provider] = await db.insert(emailProviderAccounts).values({ provider: "resend", role: "merchant", credentialRef: "test-only" })
      .onConflictDoUpdate({ target: [emailProviderAccounts.provider, emailProviderAccounts.role], set: { credentialRef: "test-only" } }).returning();
    const [user] = await db.insert(users).values({ email, emailNormalized: email }).returning();
    const [org] = await db.insert(orgs).values({ ownerUserId: user.id, name: "Replay", brandName: "Replay", replyToEmail: email }).returning();
    const [connection] = await db.insert(stripeConnections).values({ orgId: org.id, status: "active" }).returning();
    const [customer] = await db.insert(customers).values({ connectionId: connection.id, email }).returning();
    const [invoice] = await db.insert(invoices).values({ connectionId: connection.id, customerId: customer.id,
      stripeInvoiceId: "in_resend_replay", amountDue: 500, amountRemaining: 500, dueDate: now }).returning();
    const [rule] = await db.insert(dunningRules).values({ orgId: org.id, category: "invoice_unpaid", offsetDays: 0 }).returning();
    const [event] = await db.insert(dunningEvents).values({ ruleId: rule.id, invoiceId: invoice.id }).returning();
    const [outbox] = await db.insert(emailOutbox).values({ orgId: org.id, providerAccountId: provider.id, providerMessageId: messageId,
      toEmail: email, subject: "test", html: "<p>test</p>", status: "sent" }).returning();
    const [delivery] = await db.insert(emailDeliveries).values({ eventId: event.id, orgId: org.id, recipient: email, recipientNorm: email,
      providerAccountId: provider.id, providerMessageId: messageId, idempotencyKey: messageId, status: "sent", outboxId: outbox.id }).returning();

    const replies = await Promise.all([
      send("resend-complained", "email.complained", 1000),
      send("resend-delivered", "email.delivered", 2000),
      send("resend-delivered-alias", "email.delivered", 2000),
    ]);
    expect(replies.map(({ status }) => status)).toEqual([200, 200, 200]);
    expect((await send("resend-delivered", "email.delivered", 2000)).status).toBe(200);
    const tampered = await send("resend-tampered", "email.delivered", 1000, true);
    expect(tampered.status).toBe(400);
    expect(await tampered.json()).toEqual({ error: "invalid_signature" });
    expect(await db.select().from(emailDeliveries).where(eq(emailDeliveries.id, delivery.id)))
      .toMatchObject([{ status: "complained", deliveredAt: new Date(now.getTime() - 2000) }]);
    expect(await db.select().from(emailOutbox).where(eq(emailOutbox.id, outbox.id))).toMatchObject([{ status: "complained" }]);
    expect(await db.select().from(suppressionList).where(eq(suppressionList.orgId, org.id))).toMatchObject([{ reason: "complained" }]);
    expect(await db.select().from(receivablesProductEvents).where(eq(receivablesProductEvents.orgId, org.id)))
      .toMatchObject([{ event: "followup_delivered" }]);
  } finally {
    if (originalMode === undefined) delete process.env.RESEND_MODE; else process.env.RESEND_MODE = originalMode;
    if (originalSecret === undefined) delete process.env.RESEND_WEBHOOK_SECRET; else process.env.RESEND_WEBHOOK_SECRET = originalSecret;
  }
});
