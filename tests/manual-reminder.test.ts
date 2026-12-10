import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { copilotDraftVersions, customers, dunningEvents, dunningRules, emailDeliveries, emailOutbox, invoices, orgs, receivableCases, stripeConnections, suppressionList, users } from "@/db/schema";
import { hasLocalCollectionHold, invalidateCaseReminders } from "@/lib/dunning/case-hold";
import { confirmManualReminder, createCopilotDraft, manualReminderDraft, renderCopilotDraft } from "@/lib/dunning/manual-send";
import { createBillingTestDb, type BillingTestDb } from "./helpers/billing-db";
import * as stripeProvider from "@/lib/stripe/provider";

describe("manual customer reminder confirmations", () => {
  let fixture: BillingTestDb;
  let org: typeof orgs.$inferSelect;
  let customer: typeof customers.$inferSelect;
  let invoice: typeof invoices.$inferSelect;
  let rule: typeof dunningRules.$inferSelect;
  let connection: typeof stripeConnections.$inferSelect;
  let actorId: string;
  beforeAll(async () => {
    fixture = await createBillingTestDb();
    const email = "manual-owner@example.com";
    const [user] = await db.insert(users).values({ email, emailNormalized: email, emailVerifiedAt: new Date() }).returning();
    actorId = user.id;
    [org] = await db.insert(orgs).values({ ownerUserId: actorId, name: "Owner", brandName: "Owner", replyToEmail: email, replyToVerifiedAt: new Date() }).returning();
    [connection] = await db.insert(stripeConnections).values({ orgId: org.id, stripeAccountId: "acct_manual", status: "active" }).returning();
    [customer] = await db.insert(customers).values({ connectionId: connection.id, email: "customer@example.com" }).returning();
    [invoice] = await db.insert(invoices).values({
      connectionId: connection.id, customerId: customer.id, stripeInvoiceId: "in_manual", status: "open",
      amountDue: 1000, amountRemaining: 1000, currency: "usd", dueDate: new Date(),
      stripePaymentContext: { collectionMethod: "send_invoice" },
    }).returning();
    [rule] = await db.insert(dunningRules).values({ orgId: org.id, category: "invoice_unpaid", offsetDays: 0 }).returning();
  }, 60_000);
  afterAll(async () => fixture?.cleanup());

  it("does not write on draft display and rejects another organization or changed amounts", async () => {
    const [event] = await db.insert(dunningEvents).values({ ruleId: rule.id, invoiceId: invoice.id, status: "awaiting_approval" }).returning();
    const draft = manualReminderDraft({ org, customer, invoice, event, rule, connection }, null);
    expect(draft?.text).not.toContain("via Oweline");
    expect(await db.select().from(emailDeliveries)).toHaveLength(0);
    const input = { orgId: org.id, actorId, eventId: event.id, recipient: draft!.recipient, fingerprint: draft!.fingerprint };
    expect(await confirmManualReminder({ ...input, orgId: actorId })).toBe("not_found");
    await db.update(invoices).set({ amountRemaining: 850 }).where(eq(invoices.id, invoice.id));
    expect(await confirmManualReminder(input)).toBe("draft_changed");
    expect(await db.select().from(emailDeliveries)).toHaveLength(0);
    await db.update(invoices).set({ amountRemaining: 1000 }).where(eq(invoices.id, invoice.id));
  });

  it("blocks suppressed or uncertain recipients and atomically records a confirmed send exactly once", async () => {
    const [nextRule] = await db.insert(dunningRules).values({ orgId: org.id, category: "invoice_unpaid", offsetDays: 1 }).returning();
    const [event] = await db.insert(dunningEvents).values({ ruleId: nextRule.id, invoiceId: invoice.id, status: "awaiting_approval" }).returning();
    const draft = manualReminderDraft({ org, customer, invoice, event, rule: nextRule, connection }, null)!;
    const input = { orgId: org.id, actorId, eventId: event.id, recipient: draft.recipient, fingerprint: draft.fingerprint };
    await db.insert(suppressionList).values({ orgId: org.id, email: draft.recipient });
    expect(await confirmManualReminder(input)).toBe("not_eligible");
    await db.delete(suppressionList).where(eq(suppressionList.orgId, org.id));
    const [delivery] = await db.insert(emailDeliveries).values({
      eventId: event.id, orgId: org.id, recipient: draft.recipient, recipientNorm: draft.recipient,
      idempotencyKey: "fixture-unknown", status: "unknown", attemptState: "unknown",
    }).returning();
    expect(await confirmManualReminder(input)).toBe("reconciliation_required");
    await db.delete(emailDeliveries).where(eq(emailDeliveries.id, delivery.id));
    expect((await Promise.all([confirmManualReminder(input), confirmManualReminder(input)])).sort())
      .toEqual(["already_confirmed", "confirmed"]);
    expect(await db.select().from(emailDeliveries)).toMatchObject([{ status: "manual_sent", attemptState: "manual_confirmed", acceptedAt: null, deliveredAt: null }]);
    expect(await db.select().from(emailOutbox)).toMatchObject([{ status: "manual_sent", providerMessageId: null }]);
    const [confirmed] = await db.select().from(dunningEvents).where(eq(dunningEvents.id, event.id));
    expect(confirmed?.manualSendSnapshot).toMatchObject({ actorId, approvedBy: actorId, recipient: draft.recipient });
  });

  it("does not confirm a standard draft against a stale local balance or incomplete live Stripe response", async () => {
    const [nextRule] = await db.insert(dunningRules).values({ orgId: org.id, category: "invoice_unpaid", offsetDays: 9 }).returning();
    const [event] = await db.insert(dunningEvents).values({ ruleId: nextRule.id, invoiceId: invoice.id, status: "awaiting_approval" }).returning();
    const draft = manualReminderDraft({ org, customer, invoice, event, rule: nextRule, connection })!;
    const input = { orgId: org.id, actorId, eventId: event.id, recipient: draft.recipient, fingerprint: draft.fingerprint };
    const actual = await stripeProvider.getProviderForConnection(connection);
    const getInvoiceStatus = vi.fn<stripeProvider.StripeProvider["getInvoiceStatus"]>()
      .mockResolvedValueOnce({
        status: "open", disputeOpen: false,
        current: { amountRemaining: 850, currency: "usd", hostedUrl: null, stripePaymentContext: { collectionMethod: "send_invoice" } },
      })
      .mockResolvedValueOnce({ status: "open", disputeOpen: false });
    const provider = vi.spyOn(stripeProvider, "getProviderForConnection")
      .mockResolvedValue({ ...actual, mode: "live", getInvoiceStatus });
    try {
      expect(await confirmManualReminder(input)).toBe("draft_changed");
      expect(await confirmManualReminder(input)).toBe("stripe_status_unavailable");
      expect(await db.select().from(emailDeliveries).where(eq(emailDeliveries.eventId, event.id))).toHaveLength(0);
    } finally {
      provider.mockRestore();
    }
  });

  it("keeps expired promises and independent disputes protected and invalidates old drafts", async () => {
    const [nextRule] = await db.insert(dunningRules).values({ orgId: org.id, category: "invoice_unpaid", offsetDays: 2 }).returning();
    const [event] = await db.insert(dunningEvents).values({ ruleId: nextRule.id, invoiceId: invoice.id, status: "awaiting_approval" }).returning();
    const draft = manualReminderDraft({ org, customer, invoice, event, rule: nextRule, connection })!;
    const input = { orgId: org.id, actorId, eventId: event.id, recipient: draft.recipient, fingerprint: draft.fingerprint };
    const scope = { orgId: org.id, connectionId: connection.id, invoiceId: invoice.id };
    const [promise, dispute] = await db.insert(receivableCases).values([
      { ...scope, kind: "promise", status: "active", dueAt: new Date(0) },
      { ...scope, kind: "dispute", status: "open" },
    ]).returning();
    expect(await confirmManualReminder(input)).toBe("not_eligible");
    await db.update(receivableCases).set({ status: "resolved" }).where(eq(receivableCases.id, dispute.id));
    expect(await hasLocalCollectionHold(invoice)).toBe(true);
    await db.update(receivableCases).set({ status: "broken" }).where(eq(receivableCases.id, promise.id));
    expect(await hasLocalCollectionHold(invoice)).toBe(false);
    await db.update(dunningEvents).set({ status: "paused", cancelReason: "receivables_policy_blocked" }).where(eq(dunningEvents.id, event.id));
    await db.transaction(async (tx) => {
      await tx.select({ id: invoices.id }).from(invoices).where(eq(invoices.id, invoice.id)).for("update");
      await invalidateCaseReminders(tx, invoice.id);
    });
    const [held] = await db.select().from(dunningEvents).where(eq(dunningEvents.id, event.id));
    expect(held).toMatchObject({ status: "paused", cancelReason: "receivables_policy_blocked", caseReviewRequired: true, caseReviewVersion: 1 });
    expect(await confirmManualReminder(input)).toBe("draft_changed");
  });

  it("records only the reviewed Copilot version and preserves manual-send idempotency", async () => {
    const [variantRule] = await db.insert(dunningRules).values({ orgId: org.id, category: "invoice_unpaid", offsetDays: 3 }).returning();
    const [event] = await db.insert(dunningEvents).values({ ruleId: variantRule.id, invoiceId: invoice.id, status: "awaiting_approval" }).returning();
    const generation = { orgId: org.id, actorId, eventId: event.id, tone: "formal", locale: "zh" } as const;
    expect(await createCopilotDraft({ ...generation, orgId: actorId })).toBeNull();
    const draftVersionId = await createCopilotDraft(generation);
    expect(draftVersionId).toBeTruthy();
    expect(await createCopilotDraft(generation)).toBe(draftVersionId);
    const [version] = await db.select().from(copilotDraftVersions).where(eq(copilotDraftVersions.id, draftVersionId!));
    const original = manualReminderDraft({ org, customer, invoice, event, rule: variantRule, connection })!;
    const draft = renderCopilotDraft(original, version)!;
    expect(draft.text).toContain("未付金额");
    expect(draft.fingerprint).not.toBe(original.fingerprint);
    expect(await db.select().from(emailDeliveries).where(eq(emailDeliveries.eventId, event.id))).toHaveLength(0);
    const input = { orgId: org.id, actorId, eventId: event.id, recipient: draft.recipient, fingerprint: draft.fingerprint, draftVersionId: version.id };
    expect(await confirmManualReminder({ ...input, fingerprint: original.fingerprint })).toBe("draft_changed");
    await db.update(invoices).set({ amountRemaining: 850 }).where(eq(invoices.id, invoice.id));
    expect(await confirmManualReminder(input)).toBe("draft_changed");
    await db.update(invoices).set({ amountRemaining: invoice.amountRemaining }).where(eq(invoices.id, invoice.id));
    expect((await Promise.all([confirmManualReminder(input), confirmManualReminder(input)])).sort()).toEqual(["already_confirmed", "confirmed"]);
    const [result] = await db.select().from(dunningEvents).where(eq(dunningEvents.id, event.id));
    expect(result.manualSendSnapshot).toMatchObject({ copilotDraftVersionId: version.id, fingerprint: draft.fingerprint });
  });
});
