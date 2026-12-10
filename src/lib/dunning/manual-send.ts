import { getReminderRecoveryLink } from "@/lib/stripe/recovery-links";
import { isMockStripeMode } from "@/lib/stripe/mode";
import { createHash } from "node:crypto";
import { copilotPhrase, resolveCopilotWording, type CopilotLocale, type CopilotTone } from "@/lib/copilot/wording";
import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { db } from "@/db";
import { copilotDraftVersions, customers, dunningEvents, dunningRules, emailDeliveries, emailOutbox, invoices, orgs, paymentFailures, stripeConnections, suppressionList, users } from "@/db/schema";
import { hasLocalCollectionHold } from "@/lib/dunning/case-hold";
import { DUNNING_TEMPLATE_VERSION, type Tone } from "@/lib/email/templates";
import { diagnoseStripeInvoice } from "@/lib/stripe/diagnosis";
import { getProviderForConnection } from "@/lib/stripe/provider";
import { stripeCollectionHold } from "./business-safety";
import { actionForDiagnosis, reminderApprovalHash, renderReminderForRecipient } from "./reminder-approval";

type Reminder = Parameters<typeof renderReminderForRecipient>[0] & { connection: typeof stripeConnections.$inferSelect };
type Failure = Pick<typeof paymentFailures.$inferSelect, "declineCode" | "failureCategory">;

export function manualReminderDraft(row: Reminder, legacyFailure: Failure | null = null, recoveryLink?: Awaited<ReturnType<typeof getReminderRecoveryLink>>) {
  const { org, customer, invoice, event, rule, connection } = row;
  const recipient = customer.email.trim().toLowerCase();
  if (rule.orgId !== org.id || connection.orgId !== org.id || invoice.connectionId !== connection.id
    || customer.connectionId !== connection.id || invoice.customerId !== customer.id || event.ruleId !== rule.id || event.invoiceId !== invoice.id
    || connection.status !== "active" || connection.sendLockedReason || !rule.enabled || invoice.backfillStatus === "imported"
    || org.sendingStatus !== "active" || !org.replyToVerifiedAt || stripeCollectionHold(recipient, invoice.stripePaymentContext)
    || event.createdAt.getTime() + 180 * 86_400_000 <= Date.now()) return null;

  const diagnosis = diagnoseStripeInvoice({ ...invoice, legacyFailure });
  if (diagnosis.kind === "hold" || diagnosis.kind === "skip") return null;
  const action = actionForDiagnosis(diagnosis.kind);
  const rendered = renderReminderForRecipient(row, action, recipient, isMockStripeMode() ? invoice.hostedUrl : null, true, recoveryLink);
  const fingerprint = reminderApprovalHash({
    eventId: event.id, orgId: org.id, connectionId: connection.id, ruleVersion: rule.version,
    caseReviewVersion: event.caseReviewVersion || undefined,
    templateVersion: DUNNING_TEMPLATE_VERSION, recipient, diagnosis, replyTo: org.replyToEmail, ...rendered,
  });
  return {
    ...rendered,
    action,
    recipient,
    fingerprint,
    copilotFactsFingerprint: reminderApprovalHash({ fingerprint, hostedUrl: recoveryLink?.url ?? null, invoiceStatus: invoice.status,
      amount: invoice.amountRemaining, currency: invoice.currency, stripeAccountId: connection.stripeAccountId,
      customerAction: diagnosis.kind, attempts: invoice.stripePaymentContext?.attemptCount ?? null,
      nextAttempt: invoice.stripePaymentContext?.nextPaymentAttempt ?? null }),
    renderVersion: (locale: CopilotLocale, tone: Tone, closingNote: string) =>
      renderReminderForRecipient(row, action, recipient, isMockStripeMode() ? invoice.hostedUrl : null, true,
        recoveryLink, { locale, tone, closingNote }),
  };
}

type DraftVersion = typeof copilotDraftVersions.$inferSelect;
type ManualDraft = NonNullable<ReturnType<typeof manualReminderDraft>>;

export function renderCopilotDraft(base: ManualDraft, version: DraftVersion) {
  if (base.action === "manual_review" || base.copilotFactsFingerprint !== version.factsFingerprint || version.templateVersion !== DUNNING_TEMPLATE_VERSION
    || (version.locale !== "en" && version.locale !== "zh")
    || (version.tone !== "friendly" && version.tone !== "formal" && version.tone !== "concise")
    || (version.variant !== "standard" && version.variant !== "alternate")) return null;
  const phrase = copilotPhrase(version.locale, version.tone, version.variant);
  const tone: Tone = version.tone === "friendly" ? "friendly" : version.tone === "formal" ? "firm" : "final";
  const rendered = base.renderVersion(version.locale, tone, phrase);
  return { ...base, ...rendered,
    fingerprint: reminderApprovalHash({ base: base.copilotFactsFingerprint, version: version.id, ...rendered }) };
}

export async function createCopilotDraft(input: {
  orgId: string; actorId: string; eventId: string; tone: CopilotTone; locale: CopilotLocale;
}) {
  const [row] = await db.select({ event: dunningEvents, rule: dunningRules, invoice: invoices, customer: customers, org: orgs, connection: stripeConnections })
    .from(dunningEvents).innerJoin(dunningRules, eq(dunningEvents.ruleId, dunningRules.id))
    .innerJoin(invoices, eq(dunningEvents.invoiceId, invoices.id))
    .innerJoin(stripeConnections, eq(invoices.connectionId, stripeConnections.id))
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .innerJoin(orgs, eq(orgs.id, dunningRules.orgId))
    .where(and(eq(dunningEvents.id, input.eventId), eq(orgs.id, input.orgId), eq(orgs.ownerUserId, input.actorId),
      eq(stripeConnections.orgId, input.orgId))).limit(1);
  if (!row || !eligibleEvent(row.event.status, row.event.cancelReason) || await hasLocalCollectionHold(row.invoice)) return null;
  const [failure] = await db.select().from(paymentFailures)
    .where(and(eq(paymentFailures.invoiceId, row.invoice.id), isNull(paymentFailures.resolvedAt)))
    .orderBy(desc(paymentFailures.occurredAt)).limit(1);
  const [suppressed] = await db.select({ id: suppressionList.id }).from(suppressionList)
    .where(and(eq(suppressionList.orgId, input.orgId), eq(suppressionList.email, row.customer.email.trim().toLowerCase()))).limit(1);
  if (suppressed) return null;
  const recoveryLink = await getReminderRecoveryLink(input.orgId, row.invoice.id);
  const draft = manualReminderDraft(row, failure, recoveryLink);
  if (!draft || draft.action === "manual_review") return null;
  const wording = await resolveCopilotWording(input.orgId, { action: draft.action, tone: input.tone, locale: input.locale });
  const fields = {
    orgId: input.orgId, invoiceId: row.invoice.id, eventId: input.eventId, actorId: input.actorId,
    tone: input.tone, locale: input.locale, variant: wording.variant, source: wording.source, model: wording.model,
    promptVersion: wording.promptVersion, schemaVersion: wording.schemaVersion, templateVersion: DUNNING_TEMPLATE_VERSION,
    factsFingerprint: draft.copilotFactsFingerprint,
  };
  const [created] = await db.insert(copilotDraftVersions).values(fields).onConflictDoNothing()
    .returning({ id: copilotDraftVersions.id });
  if (created) return created.id;
  const [existing] = await db.select({ id: copilotDraftVersions.id }).from(copilotDraftVersions)
    .where(and(eq(copilotDraftVersions.orgId, fields.orgId), eq(copilotDraftVersions.eventId, fields.eventId),
      eq(copilotDraftVersions.factsFingerprint, fields.factsFingerprint), eq(copilotDraftVersions.locale, fields.locale),
      eq(copilotDraftVersions.tone, fields.tone), eq(copilotDraftVersions.variant, fields.variant),
      eq(copilotDraftVersions.source, fields.source), eq(copilotDraftVersions.promptVersion, fields.promptVersion),
      eq(copilotDraftVersions.schemaVersion, fields.schemaVersion),
      fields.model ? eq(copilotDraftVersions.model, fields.model) : isNull(copilotDraftVersions.model))).limit(1);
  return existing?.id ?? null;
}

interface Confirmation {
  orgId: string;
  actorId: string;
  eventId: string;
  recipient: string;
  fingerprint: string;
  draftVersionId?: string;
}

function eligibleEvent(status: string, reason: string | null) {
  return status === "awaiting_approval" || status === "pending"
    || (status === "paused" && (reason === "receivables_policy_blocked" || reason?.startsWith("sender_identity_")));
}

export function canConfirmManualReminder(status: string, reason: string | null): boolean {
  return Boolean(eligibleEvent(status, reason));
}

export async function confirmManualReminder(input: Confirmation) {
  const ownership = and(eq(dunningEvents.id, input.eventId), eq(dunningRules.orgId, input.orgId),
    eq(stripeConnections.orgId, input.orgId), eq(orgs.ownerUserId, input.actorId));
  const [candidate] = await db.select({ invoice: invoices, connection: stripeConnections, event: dunningEvents })
    .from(dunningEvents).innerJoin(dunningRules, eq(dunningEvents.ruleId, dunningRules.id))
    .innerJoin(invoices, eq(dunningEvents.invoiceId, invoices.id))
    .innerJoin(stripeConnections, eq(invoices.connectionId, stripeConnections.id))
    .innerJoin(orgs, eq(orgs.id, dunningRules.orgId)).where(ownership).limit(1);
  if (!candidate) return "not_found";
  let freshStripe: { amountRemaining: number; currency: string; stripePaymentContext: Record<string, unknown> } | undefined;
  if (eligibleEvent(candidate.event.status, candidate.event.cancelReason)) {
    if (await hasLocalCollectionHold(candidate.invoice)) return "not_eligible";
    try {
      const provider = await getProviderForConnection(candidate.connection);
      const current = await provider.getInvoiceStatus(candidate.connection.id, candidate.invoice.stripeInvoiceId);
      if (current?.status !== "open" || current.disputeOpen) return "not_eligible";
      if (provider.mode === "live") {
        if (!current.current) return "stripe_status_unavailable";
        if (stripeCollectionHold(input.recipient, current.current.stripePaymentContext)) return "not_eligible";
        freshStripe = current.current;
      }
    } catch {
      return "stripe_status_unavailable";
    }
  }

  const recoveryLink = eligibleEvent(candidate.event.status, candidate.event.cancelReason)
    ? await getReminderRecoveryLink(input.orgId, candidate.invoice.id) : null;
  return db.transaction(async (tx) => {
    // Use the same lock order as Stripe projection and case mutations.
    await tx.select({ id: stripeConnections.id }).from(stripeConnections)
      .where(and(eq(stripeConnections.id, candidate.connection.id), eq(stripeConnections.orgId, input.orgId))).for("update");
    const [lockedInvoice] = await tx.select().from(invoices)
      .where(eq(invoices.id, candidate.invoice.id)).for("update");
    if (!lockedInvoice) return "not_found";
    const [row] = await tx.select({ event: dunningEvents, rule: dunningRules, invoice: invoices, customer: customers, org: orgs, connection: stripeConnections })
      .from(dunningEvents).innerJoin(dunningRules, eq(dunningEvents.ruleId, dunningRules.id))
      .innerJoin(invoices, eq(dunningEvents.invoiceId, invoices.id))
      .innerJoin(stripeConnections, eq(invoices.connectionId, stripeConnections.id))
      .innerJoin(customers, eq(customers.id, invoices.customerId))
      .innerJoin(orgs, eq(orgs.id, dunningRules.orgId))
      .innerJoin(users, eq(users.id, orgs.ownerUserId)).where(and(ownership, eq(users.status, "active"), isNotNull(users.emailVerifiedAt)))
      .limit(1).for("update", { of: dunningEvents });
    if (!row) return "not_found";

    const recipient = input.recipient.trim().toLowerCase();
    const [delivery] = await tx.select().from(emailDeliveries).where(and(eq(emailDeliveries.eventId, row.event.id),
      eq(emailDeliveries.orgId, input.orgId), eq(emailDeliveries.recipientNorm, recipient))).limit(1);
    if (delivery?.status === "manual_sent") return "already_confirmed";
    if (await hasLocalCollectionHold(lockedInvoice, tx)) return "not_eligible";
    if (delivery && (delivery.outboxId || delivery.status !== "queued" || delivery.attemptState !== "pending")) return "reconciliation_required";
    if (!eligibleEvent(row.event.status, row.event.cancelReason)) return "not_eligible";
    if (row.connection.stripeAccountId !== candidate.connection.stripeAccountId
      || row.connection.accessTokenEncrypted !== candidate.connection.accessTokenEncrypted
      || row.connection.scope !== candidate.connection.scope) return "stripe_status_unavailable";

    const [suppressed] = await tx.select({ id: suppressionList.id }).from(suppressionList)
      .where(and(eq(suppressionList.orgId, input.orgId), eq(suppressionList.email, recipient))).limit(1);
    if (suppressed) return "not_eligible";
    const [failure] = await tx.select().from(paymentFailures)
      .where(and(eq(paymentFailures.invoiceId, row.invoice.id), isNull(paymentFailures.resolvedAt)))
      .orderBy(desc(paymentFailures.occurredAt)).limit(1);
    if (freshStripe) {
      if (freshStripe.amountRemaining !== lockedInvoice.amountRemaining || freshStripe.currency !== lockedInvoice.currency) {
        return "draft_changed";
      }
      const freshStripeContext = freshStripe.stripePaymentContext;
      const previous = diagnoseStripeInvoice({ ...lockedInvoice, legacyFailure: failure });
      const fresh = diagnoseStripeInvoice({ ...lockedInvoice, stripePaymentContext: freshStripeContext, legacyFailure: failure });
      if (previous.kind !== fresh.kind || previous.category !== fresh.category || previous.reason !== fresh.reason
        || lockedInvoice.stripePaymentContext?.attemptCount !== freshStripeContext.attemptCount
        || lockedInvoice.stripePaymentContext?.nextPaymentAttempt !== freshStripeContext.nextPaymentAttempt) return "draft_changed";
    }
    const base = manualReminderDraft(row, failure, recoveryLink);
    if (!base) return "not_eligible";
    const [version] = input.draftVersionId ? await tx.select().from(copilotDraftVersions).where(and(
      eq(copilotDraftVersions.id, input.draftVersionId), eq(copilotDraftVersions.orgId, input.orgId),
      eq(copilotDraftVersions.eventId, row.event.id), eq(copilotDraftVersions.invoiceId, row.invoice.id),
    )).limit(1) : [];
    const draft = input.draftVersionId ? version && renderCopilotDraft(base, version) : base;
    if (!draft) return "draft_changed";
    if (draft.recipient !== recipient || draft.fingerprint !== input.fingerprint) return "draft_changed";
    const idempotencyKey = `dunning:${row.event.id}:${createHash("sha256").update(recipient).digest("hex").slice(0, 12)}`;
    const now = new Date();
    const [outbox] = await tx.insert(emailOutbox).values({
      orgId: input.orgId, connectionId: row.connection.id, transportKind: "manual", senderSource: "manual",
      contentHash: draft.fingerprint, replyToEmail: row.org.replyToEmail, toEmail: recipient, subject: draft.subject,
      html: draft.html, status: "manual_sent", idempotencyKey,
    }).onConflictDoNothing().returning({ id: emailOutbox.id });
    if (!outbox) return "reconciliation_required";
    const confirmation = { outboxId: outbox.id, status: "manual_sent", attemptState: "manual_confirmed", transportKind: "manual", sentAt: now, updatedAt: now };
    if (delivery) {
      await tx.update(emailDeliveries).set(confirmation).where(eq(emailDeliveries.id, delivery.id));
    } else {
      await tx.insert(emailDeliveries).values({ eventId: row.event.id, orgId: input.orgId,
        recipient, recipientNorm: recipient, idempotencyKey, ...confirmation });
    }
    await tx.update(dunningEvents).set({
      status: "manual_sent", sentAt: now, approvedBy: input.actorId, approvedAt: now, lockedUntil: null, cancelReason: null,
      manualSendSnapshot: { actorId: input.actorId, approvedBy: input.actorId, at: now.toISOString(),
        recipient, templateVersion: DUNNING_TEMPLATE_VERSION, fingerprint: draft.fingerprint, ...(version && { copilotDraftVersionId: version.id }) },
    }).where(eq(dunningEvents.id, row.event.id));
    return "confirmed";
  });
}
