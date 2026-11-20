import { and, eq, gte, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import { db } from "@/db";
import {
  orgs, stripeConnections, customers, invoices, paymentFailures,
  dunningRules, dunningEvents, suppressionList, automationAuthorizations, users,
} from "@/db/schema";
import { daysBetween } from "@/lib/utils";
import { ruleMatchesInvoice, type RuleConditions } from "@/lib/dunning/segments";
import { enqueueWebhookEvent } from "@/lib/webhooks/dispatch";
import { signToken } from "@/lib/crypto";
import { buildDunningEmail } from "@/lib/email/templates";
import {
  SenderIdentityChangedError,
  SendingBudgetBlockedError,
  TransportSendError,
  sendEmail,
} from "@/lib/email/send";
import { notifyOrg } from "@/lib/notify/dispatch";
import { getOrgTier } from "@/lib/plans/plan";
import { plansBilling } from "@/db/schema";
import { checkOrgAccess } from "@/lib/plans/entitlements";
import { getAppUrl } from "@/lib/app-url";
import { canDelegateCategory } from "@/lib/plans/delegation";
import { snapshotCoversRule, type AutoSendSnapshot } from "@/lib/dunning/automation-auth";
import { getProviderForConnection } from "@/lib/stripe/provider";
import { emailDeliveries } from "@/db/schema";
import { resolveSenderIdentity } from "@/lib/email/sending-identity";
import { BUSINESS_SENDING_DISABLED, businessSendEnabled } from "@/lib/ops-switches";

const DAY = 86_400_000;
const MAX_SENDS_PER_24H = 5;
const MAX_SEND_ATTEMPTS = 3;
const orgCycleLocks = new Map<string, Promise<void>>();

type SendOutcome = "sent" | "paused" | "in_progress" | "skipped" | "failed";
type SendableStatus = "pending" | "approved" | "sending" | "failed" | "partially_sent";

async function withOrgCycleLock<T>(orgId: string, task: () => Promise<T>): Promise<T> {
  while (orgCycleLocks.has(orgId)) await orgCycleLocks.get(orgId);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  orgCycleLocks.set(orgId, gate);
  try {
    return await task();
  } finally {
    orgCycleLocks.delete(orgId);
    release();
  }
}

export interface CycleSummary {
  orgsProcessed: number;
  eventsCreated: number;
  eventsSent: number;
  eventsPaused: number;
  eventsSkipped: number;
  eventsFailed: number;
  /** Invoices held because the workspace is over quota after the grace window. */
  eventsHeld: number;
}

export interface PauseContext {
  invoiceStatus: string;
  disputeOpen: boolean;
  suppressed: boolean;
  sendsLast24h: number;
  promisedPaymentDate: Date | null;
}

/** Pure decision helper — unit tested. */
export function evaluatePause(ctx: PauseContext): "send" | "paused" | "skipped" {
  if (ctx.suppressed) return "skipped";
  if (ctx.promisedPaymentDate && ctx.promisedPaymentDate.getTime() > Date.now()) return "paused";
  if (ctx.invoiceStatus !== "open" || ctx.disputeOpen) return "paused";
  if (ctx.sendsLast24h >= MAX_SENDS_PER_24H) return "paused";
  return "send";
}

/** Pure helper: backfilled invoices stay paused until explicitly confirmed. */
export function canChaseInvoice(backfillStatus: string | null): boolean {
  return backfillStatus !== "imported";
}

/** Pure helper: approval queue anti-pileup — awaiting events older than 7 days auto-skip. */
export function isApprovalTimedOut(scheduledAt: Date, now: Date, maxDays = 7): boolean {
  return now.getTime() - scheduledAt.getTime() > maxDays * DAY;
}

/** Pure decision helper — which rule offsets are due for this invoice. */
export function dueOffsets(
  anchor: Date,
  now: Date,
  offsets: { offsetDays: number; ruleId: string; requireApproval: boolean }[]
): { ruleId: string; requireApproval: boolean }[] {
  // Anchor not reached yet (e.g. invoice not yet due and no failure): nothing is due.
  if (now.getTime() < anchor.getTime()) return [];
  const daysOver = Math.max(0, daysBetween(now, anchor));
  return offsets.filter((o) => daysOver >= o.offsetDays).map(({ ruleId, requireApproval }) => ({ ruleId, requireApproval }));
}

/**
 * Which pre-due reminders are due right now.
 *
 * Only negative offsets participate, and they stop firing once the invoice is
 * actually due — a "your invoice is due in 3 days" email must never go out on
 * or after the due date.
 */
export function duePreDueOffsets(
  dueDate: Date,
  now: Date,
  offsets: { offsetDays: number; ruleId: string; requireApproval: boolean }[]
): { ruleId: string; requireApproval: boolean }[] {
  if (now.getTime() >= dueDate.getTime()) return [];
  return offsets
    .filter((o) => o.offsetDays < 0 && now.getTime() >= dueDate.getTime() + o.offsetDays * DAY)
    .map(({ ruleId, requireApproval }) => ({ ruleId, requireApproval }));
}

/** Shared pause evaluation: suppression list + 24h frequency cap + promise/dispute state. */
async function pauseVerdictFor(
  invoice: { status: string; disputeOpen: boolean; promisedPaymentDate: Date | null; customerId: string },
): Promise<"send" | "paused" | "skipped"> {
  const cutoff = new Date(Date.now() - 24 * 3600_000);
  const [{ count } = { count: 0 }] = await db
    .select({ count: sql<number>`cast(count(*) as int)` })
    .from(dunningEvents)
    .innerJoin(invoices, eq(invoices.id, dunningEvents.invoiceId))
    .where(and(
      inArray(dunningEvents.status, ["sent", "partially_sent"]),
      gte(dunningEvents.sentAt, cutoff),
      eq(invoices.customerId, invoice.customerId),
    ));
  return evaluatePause({
    invoiceStatus: invoice.status,
    disputeOpen: invoice.disputeOpen,
    // Suppression is evaluated per actual recipient below, so one unsubscribed
    // billing contact cannot suppress every other legitimate recipient.
    suppressed: false,
    sendsLast24h: count,
    promisedPaymentDate: invoice.promisedPaymentDate ?? null,
  });
}

/** Runtime backstop for legacy auto-send rows created before the evidence gate. */
async function hasDelegationEvidence(orgId: string, category: string): Promise<boolean> {
  const sentRows = await db
    .select({ eventId: dunningEvents.id })
    .from(dunningEvents)
    .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
    .where(and(
      eq(dunningRules.orgId, orgId),
      eq(dunningRules.category, category as "soft" | "expired" | "hard" | "invoice_unpaid"),
      eq(dunningEvents.status, "sent"),
    ));
  const recoveredRows = await db
    .select({ eventId: dunningEvents.id })
    .from(dunningEvents)
    .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
    .innerJoin(invoices, eq(invoices.id, dunningEvents.invoiceId))
    .innerJoin(paymentFailures, eq(paymentFailures.invoiceId, invoices.id))
    .where(and(
      eq(dunningRules.orgId, orgId),
      eq(dunningRules.category, category as "soft" | "expired" | "hard" | "invoice_unpaid"),
      eq(dunningEvents.status, "sent"),
      eq(paymentFailures.resolution, "our_flow"),
    ));
  const sent = new Set(sentRows.map((row) => row.eventId)).size;
  const recovered = new Set(recoveredRows.map((row) => row.eventId)).size;
  return canDelegateCategory(sent, recovered);
}

function approvalHashFor(input: {
  ruleId: string;
  ruleVersion: number;
  category: string;
  tone: string;
  recipients: string[];
  requireApproval: boolean;
  invoiceId: string;
  amountDueCents: number;
  dueDate: string;
  customerEmail: string;
  orgBrandName: string;
  orgReplyToEmail: string;
  senderVersionHash: string;
}) {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

async function sendEvent(
  eventId: string,
  expectedStatus: SendableStatus = "pending",
): Promise<SendOutcome> {
  const [row] = await db
    .select({
      event: dunningEvents,
      rule: dunningRules,
      invoice: invoices,
      customer: customers,
      org: orgs,
    })
    .from(dunningEvents)
    .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
    .innerJoin(invoices, eq(invoices.id, dunningEvents.invoiceId))
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .innerJoin(orgs, eq(orgs.id, dunningRules.orgId))
    .where(eq(dunningEvents.id, eventId))
    .limit(1);
  if (!row) return "paused";
  if (!canChaseInvoice(row.invoice.backfillStatus)) {
    await db.update(dunningEvents).set({ status: "paused", cancelReason: "backfill_confirmation_required", lockedUntil: null }).where(eq(dunningEvents.id, eventId));
    return "paused";
  }
  if (!row.rule.enabled) {
    await db.update(dunningEvents).set({ status: "skipped", cancelReason: "rule_disabled" }).where(eq(dunningEvents.id, eventId));
    return "skipped";
  }

  const [owner] = await db
    .select({ emailVerifiedAt: users.emailVerifiedAt, status: users.status })
    .from(users)
    .where(eq(users.id, row.org.ownerUserId))
    .limit(1);
  const [connection] = await db
    .select({
      status: stripeConnections.status,
      scope: stripeConnections.scope,
      syncFailures: stripeConnections.syncFailures,
      sendLockedReason: stripeConnections.sendLockedReason,
    })
    .from(stripeConnections)
    .where(eq(stripeConnections.id, row.invoice.connectionId))
    .limit(1);
  if (
    !owner?.emailVerifiedAt
    || owner.status !== "active"
    || row.org.sendingStatus !== "active"
    || !row.org.replyToVerifiedAt
    || !connection
    || connection.status !== "active"
    || connection.sendLockedReason
    || connection.syncFailures >= MAX_SEND_ATTEMPTS
  ) {
    await db.update(dunningEvents).set({
      status: "paused",
      lockedUntil: null,
      cancelReason: connection?.sendLockedReason ?? "sending_identity_not_ready",
    }).where(eq(dunningEvents.id, eventId));
    return "paused";
  }
  const resolvedSender = await resolveSenderIdentity(row.org.id, row.invoice.connectionId);
  if (!resolvedSender.ok) {
    await db.update(dunningEvents).set({
      status: "paused",
      lockedUntil: null,
      cancelReason: `sender_identity_${resolvedSender.reason}`,
    }).where(eq(dunningEvents.id, eventId));
    return "paused";
  }
  const sender = resolvedSender.identity;

  const currentApprovalHash = approvalHashFor({
    ruleId: row.rule.id,
    ruleVersion: row.rule.version,
    category: row.rule.category,
    tone: row.rule.tone,
    recipients: row.rule.recipients ?? [],
    requireApproval: row.rule.requireApproval,
    invoiceId: row.invoice.id,
    amountDueCents: row.invoice.amountDue,
    dueDate: row.invoice.dueDate.toISOString(),
    customerEmail: row.customer.email.trim().toLowerCase(),
    orgBrandName: row.org.brandName,
    orgReplyToEmail: row.org.replyToEmail,
    senderVersionHash: sender.versionHash,
  });
  if (expectedStatus === "approved" && row.event.approvalHash !== currentApprovalHash) {
    await db.update(dunningEvents).set({
      status: "awaiting_approval",
      approvedAt: null,
      approvedBy: null,
      approvalHash: null,
    }).where(eq(dunningEvents.id, eventId));
    return "paused";
  }

  if (
    expectedStatus !== "approved"
    && row.rule.requireApproval
    && row.event.approvalHash !== currentApprovalHash
  ) {
    await db.update(dunningEvents).set({
      status: "awaiting_approval",
      approvedAt: null,
      approvedBy: null,
      approvalHash: null,
      lockedUntil: null,
      cancelReason: "approval_required",
    }).where(eq(dunningEvents.id, eventId));
    return "paused";
  }

  let activeAutomationAuthId: string | null = null;
  if (
    (expectedStatus === "pending" || expectedStatus === "sending")
    && !row.rule.requireApproval
  ) {
    // V2.1 fail-closed: an active per-category authorization whose scope
    // snapshot still covers the current rule and sender identity is required
    // before any automatic send. Client state is never authoritative.
    if (!(await hasDelegationEvidence(row.org.id, row.rule.category))) {
      await db
        .update(dunningEvents)
        .set({ status: "awaiting_approval", lockedUntil: null })
        .where(and(eq(dunningEvents.id, eventId), eq(dunningEvents.status, expectedStatus)));
      return "paused";
    }
    const [auth] = await db
      .select()
      .from(automationAuthorizations)
      .where(and(
        eq(automationAuthorizations.orgId, row.org.id),
        eq(automationAuthorizations.category, row.rule.category),
        eq(automationAuthorizations.status, "active"),
      ))
      .limit(1);
    const covered = auth
      && snapshotCoversRule(
        auth.snapshot as unknown as AutoSendSnapshot,
        row.rule,
        { ...row.org, resolvedSender: sender },
      );
    if (!covered) {
      if (auth) {
        await db
          .update(automationAuthorizations)
          .set({ status: "suspended", suspendReason: "scope_changed", revokedAt: new Date() })
          .where(eq(automationAuthorizations.id, auth.id));
        await notifyOrg(
          row.org.id,
          "Automatic sending suspended",
          `Category ${row.rule.category}: the saved authorization no longer covers the current rule. Events were returned to manual approval.`,
        );
      }
      await db
        .update(dunningEvents)
        .set({ status: "awaiting_approval", lockedUntil: null })
        .where(and(eq(dunningEvents.id, eventId), eq(dunningEvents.status, expectedStatus)));
      return "paused";
    }
    activeAutomationAuthId = auth.id;
  }

  const verdict = await pauseVerdictFor(row.invoice);
  if (verdict !== "send") {
    await db.update(dunningEvents).set({ status: verdict }).where(eq(dunningEvents.id, eventId));
    return verdict;
  }

  const provider = await getProviderForConnection(connection);
  if (provider.mode === "live") {
    try {
      const remote = await provider.getInvoiceStatus(row.invoice.connectionId, row.invoice.stripeInvoiceId);
      if (!remote || remote.status !== "open" || remote.disputeOpen) {
        await db.update(dunningEvents).set({ status: "skipped", cancelReason: "remote_invoice_not_open" }).where(eq(dunningEvents.id, eventId));
        return "skipped";
      }
    } catch {
      await db.update(dunningEvents).set({ status: "paused", cancelReason: "remote_status_unavailable" }).where(eq(dunningEvents.id, eventId));
      return "paused";
    }
  }

  // Atomic claim: only one worker may move this event from its expected state
  // into the send state. A concurrent approval/cron run therefore cannot send
  // the same event twice.
  const claimed = await db
    .update(dunningEvents)
    .set({ status: "sending", lockedUntil: new Date(Date.now() + 10 * 60_000), attempts: sql`${dunningEvents.attempts} + 1`, authorizationId: activeAutomationAuthId })
    .where(and(
      eq(dunningEvents.id, eventId),
      eq(dunningEvents.status, expectedStatus),
      lt(dunningEvents.attempts, MAX_SEND_ATTEMPTS),
      or(sql`${dunningEvents.lockedUntil} is null`, sql`${dunningEvents.lockedUntil} < now()`),
    ))
    .returning({ id: dunningEvents.id });
  if (claimed.length === 0) {
    const [current] = await db
      .select({ attempts: dunningEvents.attempts })
      .from(dunningEvents)
      .where(eq(dunningEvents.id, eventId))
      .limit(1);
    if (current && current.attempts >= MAX_SEND_ATTEMPTS) {
      await db.update(dunningEvents).set({ status: "failed", lockedUntil: null, cancelReason: "max_attempts" }).where(eq(dunningEvents.id, eventId));
      return "failed";
    }
    return "skipped";
  }

  // Close the check/claim race: a void, uncollectible or dispute event may
  // arrive while we are preparing this send. Re-read the invoice after the
  // atomic claim and abandon the send if it is no longer collectible.
  const [currentInvoice] = await db
    .select({ status: invoices.status, disputeOpen: invoices.disputeOpen })
    .from(invoices)
    .where(eq(invoices.id, row.invoice.id))
    .limit(1);
  if (!currentInvoice || currentInvoice.status !== "open" || currentInvoice.disputeOpen) {
    await db.update(dunningEvents).set({ status: "skipped", sentAt: null }).where(eq(dunningEvents.id, eventId));
    return "skipped";
  }

  const { tier } = await getOrgTier(row.org.id);
  const extraContacts = row.customer.billingContacts ?? [];
  const ruleRecipients = row.rule.recipients ?? ["billing"];
  const explicitRecipients = ruleRecipients.filter((value) => value.includes("@"));
  const routeBilling = ruleRecipients.includes("billing") || ruleRecipients.length === 0;
  // Deterministic order: primary debtor first, then stored billing contacts,
  // then rule-level recipients. The tier only decides how many survive.
  const candidates = Array.from(new Set([
    row.customer.email.trim().toLowerCase(),
    ...(routeBilling ? extraContacts.map((email) => email.trim().toLowerCase()) : []),
    ...explicitRecipients.map((email) => email.trim().toLowerCase()),
  ])).filter((email) => email.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email));
  const suppressedRecipients = candidates.length
    ? await db
        .select({ email: suppressionList.email })
        .from(suppressionList)
        .where(and(eq(suppressionList.orgId, row.org.id), inArray(suppressionList.email, candidates)))
    : [];
  const suppressedEmails = new Set(suppressedRecipients.map((item) => item.email));
  // Suppressed addresses must not consume a slot, so cap after filtering.
  const recipients = candidates
    .filter((email) => !suppressedEmails.has(email))
    .slice(0, Math.max(0, tier.maxRecipientsPerEmail));
  if (recipients.length === 0) {
    await db.update(dunningEvents).set({ status: "skipped", cancelReason: "all_recipients_suppressed" }).where(eq(dunningEvents.id, eventId));
    return "skipped";
  }

  await db.insert(emailDeliveries).values(
    recipients.map((recipient) => ({
      eventId,
      orgId: row.org.id,
      recipient,
      recipientNorm: recipient,
      idempotencyKey: `dunning:${eventId}:${createHash("sha256").update(recipient).digest("hex").slice(0, 12)}`,
      status: "queued",
    })),
  ).onConflictDoNothing();

  let lastResult: Awaited<ReturnType<typeof sendEmail>> | null = null;
  let sentCount = 0;
  let failedCount = 0;
  let unknownCount = 0;
  let inProgressCount = 0;
  let budgetPaused = false;
  let identityPaused = false;
  let cancelledBeforeSend = false;
  for (const to of recipients) {
    const [stillCollectible] = await db
      .select({ status: invoices.status, disputeOpen: invoices.disputeOpen })
      .from(invoices)
      .where(eq(invoices.id, row.invoice.id))
      .limit(1);
    if (!stillCollectible || stillCollectible.status !== "open" || stillCollectible.disputeOpen) {
      cancelledBeforeSend = true;
      break;
    }
    const [delivery] = await db
      .select()
      .from(emailDeliveries)
      .where(and(eq(emailDeliveries.eventId, eventId), eq(emailDeliveries.recipientNorm, to)))
      .limit(1);
    if (
      !delivery
      || delivery.status === "sent"
      || delivery.status === "delivered"
    ) {
      if (delivery) sentCount++;
      continue;
    }
    if (delivery.attemptState === "unknown" || delivery.status === "unknown") {
      unknownCount++;
      continue;
    }
    if (delivery.status === "sending") {
      if (Date.now() - delivery.updatedAt.getTime() < 10 * 60_000) {
        inProgressCount++;
        continue;
      }
      await db.update(emailDeliveries).set({
        status: "unknown",
        attemptState: "unknown",
        error: "delivery_lease_expired",
        unknownAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(emailDeliveries.id, delivery.id));
      unknownCount++;
      continue;
    }
    const deliveryClaim = await db
      .update(emailDeliveries)
      .set({ status: "sending", updatedAt: new Date() })
      .where(and(eq(emailDeliveries.id, delivery.id), inArray(emailDeliveries.status, ["queued", "failed"])))
      .returning({ id: emailDeliveries.id });
    if (deliveryClaim.length === 0) {
      if (delivery.status === "sending") inProgressCount++;
      continue;
    }
    const email = buildDunningEmail({
      brandName: row.org.brandName,
      customerName: row.customer.name,
      invoiceRef: row.invoice.stripeInvoiceId.replace("in_demo_", "#").slice(-8),
      amountDueCents: row.invoice.amountRemaining,
      currency: row.invoice.currency,
      dueDate: row.invoice.dueDate,
      hostedUrl: row.invoice.hostedUrl,
      tone: row.rule.tone as "friendly" | "firm" | "final",
      category: row.rule.category,
      unsubscribeUrl:
        getAppUrl() +
        "/api/unsubscribe/" +
        signToken({ email: to, orgId: row.org.id, type: "unsubscribe", exp: row.event.createdAt.getTime() + 180 * DAY }),
    });
    try {
      const result = await sendEmail({
        orgId: row.org.id,
        to,
        subject: email.subject,
        html: email.html,
        idempotencyKey: `dunning:${eventId}:${createHash("sha256").update(to).digest("hex").slice(0, 12)}`,
        connectionId: row.invoice.connectionId,
        sender,
      });
      lastResult = result;
      // Preserve the transport ledger link for every outcome, including unknown.
      await db.update(emailDeliveries).set({ outboxId: result.id }).where(eq(emailDeliveries.id, delivery.id));
      if (result.status === "in_progress") {
        inProgressCount++;
        await db.update(emailDeliveries).set({
          status: "sending",
          attemptState: "pending",
          updatedAt: new Date(),
        }).where(eq(emailDeliveries.id, delivery.id));
        continue;
      }
      if (result.state === "unknown") {
        unknownCount++;
        await db.update(emailDeliveries).set({
          status: "unknown",
          attemptState: "unknown",
          error: "provider_result_unknown",
          unknownAt: new Date(),
          updatedAt: new Date(),
        }).where(eq(emailDeliveries.id, delivery.id));
        continue;
      }
      if (result.state === "definitely_rejected") {
        failedCount++;
        await db.update(emailDeliveries).set({
          status: "failed",
          attemptState: "definitely_rejected",
          error: "provider_rejected",
          updatedAt: new Date(),
        }).where(eq(emailDeliveries.id, delivery.id));
        continue;
      }
      if (result.state === "accepted") {
        sentCount++;
        await db.update(emailDeliveries).set({
          status: "sent",
          attemptState: "accepted",
          providerAccountId: sender.providerAccountId,
          transportKind: sender.transportKind,
          identityRevision: sender.identityRevision,
          outboxId: result.id,
          providerMessageId: result.providerMessageId ?? null,
          acceptedAt: new Date(),
          sentAt: new Date(),
          updatedAt: new Date(),
        }).where(eq(emailDeliveries.id, delivery.id));
        continue;
      }
      unknownCount++;
      await db.update(emailDeliveries).set({
        status: "unknown",
        attemptState: "unknown",
        error: "unrecognized_send_result",
        unknownAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(emailDeliveries.id, delivery.id));
    } catch (error) {
      if (error instanceof SendingBudgetBlockedError) {
        budgetPaused = true;
        await db.update(emailDeliveries).set({
          status: "paused",
          error: `sending_budget_${error.reason}`,
          updatedAt: new Date(),
        }).where(eq(emailDeliveries.id, delivery.id));
        break;
      }
      if (error instanceof SenderIdentityChangedError) {
        identityPaused = true;
        await db.update(emailDeliveries).set({
          status: "paused",
          error: "sender_identity_changed",
          updatedAt: new Date(),
        }).where(eq(emailDeliveries.id, delivery.id));
        break;
      }
      const unknown = !(error instanceof TransportSendError) || error.state === "unknown";
      if (unknown) unknownCount++;
      else failedCount++;
      await db.update(emailDeliveries).set({
        status: unknown ? "unknown" : "failed",
        attemptState: unknown ? "unknown" : "definitely_rejected",
        error: error instanceof Error ? error.message.slice(0, 500) : "delivery_failed",
        unknownAt: unknown ? new Date() : undefined,
        updatedAt: new Date(),
      }).where(eq(emailDeliveries.id, delivery.id));
    }
  }
  const finalStatus = budgetPaused
    ? "paused"
    : identityPaused
      ? "paused"
    : cancelledBeforeSend
      ? sentCount > 0 ? "partially_sent" : "cancelled"
      : sentCount > 0
        ? (failedCount > 0 || unknownCount > 0 || inProgressCount > 0 ? "partially_sent" : "sent")
        : inProgressCount > 0 && failedCount === 0 && unknownCount === 0
          ? "sending"
          : failedCount > 0 || unknownCount > 0
            ? "failed"
            : "skipped";
  await db.update(dunningEvents).set({
    status: finalStatus,
    sentAt: sentCount > 0 ? new Date() : null,
    lockedUntil: null,
    emailMessageId: lastResult?.id ?? null,
    cancelReason: budgetPaused
      ? "sending_budget_exceeded"
      : identityPaused
        ? "sender_identity_changed"
      : cancelledBeforeSend
        ? "invoice_no_longer_collectible"
        : null,
  }).where(and(eq(dunningEvents.id, eventId), eq(dunningEvents.status, "sending")));
  if (sentCount > 0) return "sent";
  if (inProgressCount > 0) return "in_progress";
  if (budgetPaused || identityPaused) return "paused";
  if (cancelledBeforeSend) return "skipped";
  return failedCount > 0 || unknownCount > 0 ? "failed" : "skipped";
}

/** Hourly cycle (Cron + manual trigger). Creates due events, then sends auto-send ones. */
export async function runDunningCycle(orgId?: string): Promise<CycleSummary> {
  const now = new Date();
  const summary: CycleSummary = { orgsProcessed: 0, eventsCreated: 0, eventsSent: 0, eventsPaused: 0, eventsSkipped: 0, eventsFailed: 0, eventsHeld: 0 };
  if (!businessSendEnabled()) {
    console.log(`[dunning] skipped: ${BUSINESS_SENDING_DISABLED}`);
    return summary;
  }

  // Lazy trial downgrade: expired trials become read-only rows.
  await db.update(plansBilling).set({ plan: "read_only" }).where(and(eq(plansBilling.plan, "trial"), sql`${plansBilling.trialEndsAt} < now()`));

  const allOrgs = orgId
    ? await db.select().from(orgs).where(eq(orgs.id, orgId))
    : await db.select().from(orgs);
  for (const org of allOrgs) {
    await withOrgCycleLock(org.id, async () => {
    const conns = await db.select().from(stripeConnections).where(and(eq(stripeConnections.orgId, org.id), eq(stripeConnections.status, "active")));
    if (conns.length === 0) return;
    // Unified entitlement gate: read-only, over-limit and legacy free rows
    // cannot create or send new collection activity.
    const access = await checkOrgAccess(org.id, "runDunning", { now });
    if (!access.allowed) return;
    summary.orgsProcessed++;
    const connIds = conns.map((c) => c.id);

    // Quota gate: once the grace window is over we stop creating NEW collection
    // work for this org, but in-flight events are untouched below.
    const quotaBlocked = access.quota.state === "exceeded";
    if (!quotaBlocked) {
      await db
        .update(invoices)
        .set({ dunningHeldAt: null })
        .where(and(inArray(invoices.connectionId, connIds), sql`${invoices.dunningHeldAt} is not null`));
    }

    // Approval anti-pileup: skip awaiting events older than 7 days.
    await db.execute(sql`update dunning_events de set status = 'skipped' from dunning_rules dr where de.rule_id = dr.id and dr.org_id = ${org.id} and de.status = 'awaiting_approval' and de.scheduled_at < now() - interval '7 days'`);

    const rules = await db.select().from(dunningRules).where(and(eq(dunningRules.orgId, org.id), eq(dunningRules.enabled, true)));
    const byCategory = new Map<string, {
      offsetDays: number;
      ruleId: string;
      requireApproval: boolean;
      trigger: string;
      conditions: RuleConditions;
    }[]>();
    for (const r of rules) {
      const list = byCategory.get(r.category) ?? [];
      list.push({
        offsetDays: r.offsetDays,
        ruleId: r.id,
        requireApproval: r.requireApproval,
        trigger: r.trigger ?? "after_failure",
        conditions: {
          minAmountCents: r.minAmountCents ?? null,
          maxAmountCents: r.maxAmountCents ?? null,
          customerScope: (r.customerScope ?? "any") as RuleConditions["customerScope"],
          metadataKey: r.metadataKey ?? null,
          metadataValue: r.metadataValue ?? null,
        },
      });
      byCategory.set(r.category, list);
    }

    // One aggregate for "is this the customer's first invoice", instead of a
    // query per invoice.
    const firstInvoiceRows = await db
      .select({
        customerId: invoices.customerId,
        firstAt: sql<Date>`min(${invoices.createdAtStripe})`,
      })
      .from(invoices)
      .where(inArray(invoices.connectionId, connIds))
      .groupBy(invoices.customerId);
    const firstInvoiceByCustomer = new Map(firstInvoiceRows.map((row) => [row.customerId, new Date(row.firstAt).getTime()]));

    const invRows = await db
      .select({ invoice: invoices, customer: customers })
      .from(invoices)
      .innerJoin(customers, eq(customers.id, invoices.customerId))
      .where(and(
        inArray(invoices.connectionId, connIds),
        eq(invoices.status, "open"),
        or(isNull(invoices.backfillStatus), ne(invoices.backfillStatus, "imported")),
      ));

    let awaitingCreated = 0;
    for (const { invoice, customer } of invRows) {
      const [latestFailure] = await db
        .select()
        .from(paymentFailures)
        .where(eq(paymentFailures.invoiceId, invoice.id))
        .orderBy(sql`${paymentFailures.occurredAt} desc`)
        .limit(1);
      const category = latestFailure?.failureCategory ?? "invoice_unpaid";
      const anchor = latestFailure ? latestFailure.occurredAt : invoice.dueDate;
      const firstAt = firstInvoiceByCustomer.get(customer.id);
      const isNewCustomer = firstAt !== undefined && invoice.createdAtStripe.getTime() <= firstAt;
      // Before the due date only pre-due rules apply; from the due date on only
      // after-failure rules do.
      const isBeforeDue = now.getTime() < invoice.dueDate.getTime();
      const offsets = (byCategory.get(category) ?? []).filter((entry) => {
        const wantsPreDue = entry.trigger === "before_due";
        if (wantsPreDue !== isBeforeDue) return false;
        // Defence in depth: even if a conditioned rule survived an incomplete
        // downgrade, a tier without segmentation must never execute it.
        if (!entry.conditions) return true;
        const conditioned = entry.conditions.minAmountCents !== null
          || entry.conditions.maxAmountCents !== null
          || entry.conditions.customerScope !== "any"
          || Boolean(entry.conditions.metadataKey);
        if (conditioned && !access.tier.ruleConditions) return false;
        return ruleMatchesInvoice({
          rule: entry.conditions,
          amountTotalCents: invoice.amountTotal ?? invoice.amountDue,
          currency: invoice.currency,
          isNewCustomer,
          customerMetadata: customer.metadata,
        });
      });
      const existing = await db
        .select({ ruleId: dunningEvents.ruleId })
        .from(dunningEvents)
        .where(eq(dunningEvents.invoiceId, invoice.id));
      const existingRuleIds = new Set(existing.map((e) => e.ruleId));
      const due = isBeforeDue
        ? duePreDueOffsets(invoice.dueDate, now, offsets)
        : dueOffsets(anchor, now, offsets);

      if (quotaBlocked) {
        const pending = due.filter((o) => !existingRuleIds.has(o.ruleId));
        if (pending.length > 0 && !invoice.dunningHeldAt) {
          await db.update(invoices).set({ dunningHeldAt: now }).where(eq(invoices.id, invoice.id));
          summary.eventsHeld++;
        }
        continue;
      }

      for (const o of due) {
        if (existingRuleIds.has(o.ruleId)) continue;
        const inserted = await db.insert(dunningEvents).values({
          invoiceId: invoice.id,
          ruleId: o.ruleId,
          status: o.requireApproval ? "awaiting_approval" : "pending",
          scheduledAt: now,
        }).onConflictDoNothing().returning({ id: dunningEvents.id });
        if (inserted.length > 0) {
          summary.eventsCreated++;
          if (o.requireApproval) awaitingCreated++;
        }
      }
    }

    if (awaitingCreated > 0) {
      await enqueueWebhookEvent(org.id, "approval.created", { count: awaitingCreated });
    }

    // Path B notification: merged digest, de-duplicated to one per 24h.
    const [oldestAwaiting] = await db
      .select({ scheduledAt: dunningEvents.scheduledAt })
      .from(dunningEvents)
      .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
      .where(and(eq(dunningRules.orgId, org.id), eq(dunningEvents.status, "awaiting_approval")))
      .orderBy(dunningEvents.scheduledAt)
      .limit(1);
    const oldestDays = oldestAwaiting ? Math.floor((now.getTime() - oldestAwaiting.scheduledAt.getTime()) / DAY) : 0;
    const digestDue = awaitingCreated > 0 || oldestDays >= 2;
    const lastDigestAt = org.approvalDigestLastSentAt?.getTime() ?? 0;
    if (digestDue && now.getTime() - lastDigestAt >= DAY) {
      const oldestNote = oldestDays >= 2 ? ` Oldest one has been waiting ${oldestDays} day(s).` : "";
      const notification = await notifyOrg(org.id, "Oweline: approval needed", `${awaitingCreated > 0 ? awaitingCreated + " new" : "Several"} dunning email(s) are awaiting your approval.${oldestNote}`);
      // Only record a digest as sent when at least one configured channel
      // actually accepted it; otherwise leave the next cycle free to retry.
      if (notification.succeeded > 0) {
        await db.update(orgs).set({ approvalDigestLastSentAt: now }).where(eq(orgs.id, org.id));
      }
    }
    // Resume channel: paused is a SNOOZE, not a terminal state. Re-evaluate
    // every paused event; when the pause condition cleared (promise date
    // passed, 24h frequency window slid open) it returns to pending and is
    // picked up by the send pass below.
    const pausedRows = await db
      .select({ ev: dunningEvents, inv: invoices, cust: customers, rule: dunningRules })
      .from(dunningEvents)
      .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
      .innerJoin(invoices, eq(invoices.id, dunningEvents.invoiceId))
      .innerJoin(customers, eq(customers.id, invoices.customerId))
      .where(and(eq(dunningRules.orgId, org.id), eq(dunningEvents.status, "paused")));
    for (const p of pausedRows) {
      if (!p.rule.enabled) {
        await db.update(dunningEvents).set({ status: "skipped", cancelReason: "rule_disabled" }).where(eq(dunningEvents.id, p.ev.id));
        continue;
      }
      const verdict = await pauseVerdictFor(p.inv);
      if (verdict === "send") {
        await db
          .update(dunningEvents)
          .set({
            status: p.rule.requireApproval ? "awaiting_approval" : "pending",
            approvalHash: null,
            approvedAt: null,
            approvedBy: null,
            cancelReason: null,
          })
          .where(and(eq(dunningEvents.id, p.ev.id), eq(dunningEvents.status, "paused")));
      } else if (verdict === "skipped") {
        await db.update(dunningEvents).set({ status: "skipped", cancelReason: "pause_condition_terminal" }).where(eq(dunningEvents.id, p.ev.id));
      }
    }

    // Recover worker crashes and transient delivery failures. Provider
    // idempotency keys make retrying safe even when the external call succeeded
    // but the process died before recording that result.
    const recoverable = await db
      .select({ ev: dunningEvents })
      .from(dunningEvents)
      .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
      .where(and(
        eq(dunningRules.orgId, org.id),
        lt(dunningEvents.attempts, MAX_SEND_ATTEMPTS),
        or(
          eq(dunningEvents.status, "approved"),
          and(
            eq(dunningEvents.status, "sending"),
            or(isNull(dunningEvents.lockedUntil), lt(dunningEvents.lockedUntil, now)),
          ),
          and(
            inArray(dunningEvents.status, ["failed", "partially_sent"]),
            or(
              isNull(dunningEvents.sentAt),
              lt(dunningEvents.sentAt, new Date(now.getTime() - 15 * 60_000)),
            ),
          ),
        ),
      ));
    for (const r of recoverable) {
      try {
        const verdict = await sendEvent(r.ev.id, r.ev.status as SendableStatus);
        if (verdict === "sent") summary.eventsSent++;
        else if (verdict === "in_progress") summary.eventsHeld++;
        else if (verdict === "paused") {
          summary.eventsPaused++;
          await enqueueWebhookEvent(org.id, "dunning.paused", { eventId: r.ev.id });
        }
        else if (verdict === "failed") summary.eventsFailed++;
        else summary.eventsSkipped++;
      } catch {
        summary.eventsFailed++;
      }
    }

    // Send pass: auto-send pending events whose time has come
    const pending = await db
      .select({ id: dunningEvents.id })
      .from(dunningEvents)
      .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
      .where(and(eq(dunningRules.orgId, org.id), eq(dunningEvents.status, "pending")));
    for (const p of pending) {
      try {
        const verdict = await sendEvent(p.id);
        if (verdict === "sent") summary.eventsSent++;
        else if (verdict === "in_progress") summary.eventsHeld++;
        else if (verdict === "paused") {
          summary.eventsPaused++;
          await enqueueWebhookEvent(org.id, "dunning.paused", { eventId: p.id });
        }
        else if (verdict === "failed") summary.eventsFailed++;
        else summary.eventsSkipped++;
      } catch {
        summary.eventsFailed++;
      }
    }
    });
  }
  return summary;
}

/** Manual approval from the queue: send immediately (pause checks still apply). */
export async function approveAndSend(eventId: string, approvedBy?: string): Promise<SendOutcome> {
  if (!businessSendEnabled()) {
    console.log(`[dunning] approve skipped: ${BUSINESS_SENDING_DISABLED}`);
    return "skipped";
  }
  const [row] = await db
    .select({ event: dunningEvents, rule: dunningRules, invoice: invoices, customer: customers, org: orgs })
    .from(dunningEvents)
    .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
    .innerJoin(invoices, eq(invoices.id, dunningEvents.invoiceId))
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .innerJoin(orgs, eq(orgs.id, dunningRules.orgId))
    .where(and(eq(dunningEvents.id, eventId), eq(dunningEvents.status, "awaiting_approval")))
    .limit(1);
  if (!row) return "skipped";
  const resolvedSender = await resolveSenderIdentity(row.org.id, row.invoice.connectionId);
  if (!resolvedSender.ok) return "paused";
  const approvalHash = approvalHashFor({
    ruleId: row.rule.id,
    ruleVersion: row.rule.version,
    category: row.rule.category,
    tone: row.rule.tone,
    recipients: row.rule.recipients ?? [],
    requireApproval: row.rule.requireApproval,
    invoiceId: row.invoice.id,
    amountDueCents: row.invoice.amountDue,
    dueDate: row.invoice.dueDate.toISOString(),
    customerEmail: row.customer.email.trim().toLowerCase(),
    orgBrandName: row.org.brandName,
    orgReplyToEmail: row.org.replyToEmail,
    senderVersionHash: resolvedSender.identity.versionHash,
  });
  await db.update(dunningEvents).set({
    status: "approved",
    approvedBy: approvedBy ?? null,
    approvedAt: new Date(),
    approvalHash,
    ruleVersion: row.rule.version,
  }).where(eq(dunningEvents.id, eventId));
  return sendEvent(eventId, "approved");
}

export async function skipEvent(eventId: string) {
  await db
    .update(dunningEvents)
    .set({ status: "skipped", lockedUntil: null, cancelReason: "manual_skip" })
    .where(and(
      eq(dunningEvents.id, eventId),
      inArray(dunningEvents.status, ["awaiting_approval", "approved", "paused", "pending", "failed"]),
    ));
}
