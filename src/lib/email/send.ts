import { createHash, randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  emailDeliveryAttempts,
  emailOutbox,
  emailSenderDomains,
  orgs,
  suppressionList,
} from "@/db/schema";
import { decrypt } from "@/lib/crypto";
import { getOrgTier } from "@/lib/plans/plan";
import { recordReceivablesEvent } from "@/lib/receivables-telemetry";
import { releaseSendingBudget, reserveSendingBudget, type SendingBudgetReservation } from "./sending-budget";
import {
  buildFromHeader,
  resolveSenderIdentity,
  type ResolvedSenderIdentity,
} from "./sending-identity";
import {
  TransportSendError,
  type MailPurpose,
  type ImmutableMail,
  type SendResult,
  type TransportKind,
} from "./transport";
import { dispatchTransport } from "./transport-router";
import { BUSINESS_SENDING_DISABLED, businessSendEnabled } from "@/lib/ops-switches";
import { assertTransportPurpose, RECEIVABLES_POLICY_BLOCKED } from "./provider-policy";
export { RECEIVABLES_POLICY_BLOCKED } from "./provider-policy";

export { TransportSendError, type SendResult } from "./transport";

export interface SendInput {
  orgId: string;
  to: string;
  subject: string;
  html: string;
  text?: string;
  connectionId?: string | null;
  sender?: ResolvedSenderIdentity;
  expectedIdentityHash?: string;
  mailboxId?: string;
  allowUnvalidatedMailbox?: boolean;
  countAgainstBudget?: boolean;
  purpose?: MailPurpose;
  /** Stable key for retry-safe sends. The same key skips an already-sent row. */
  idempotencyKey?: string;
  /** Rechecks mutable business state after claiming the Outbox entry. */
  beforeDispatch?: () => Promise<void>;
}

export class SenderIdentityChangedError extends Error {
  constructor() {
    super("sender_identity_changed");
    this.name = "SenderIdentityChangedError";
  }
}

export class SendingBudgetBlockedError extends Error {
  constructor(readonly reason: string) {
    super(`Sending budget blocked: ${reason}`);
    this.name = "SendingBudgetBlockedError";
  }
}

function isDeliverableEmail(value: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value) && value.length <= 254;
}

function isLocallyBlockedDelivery(code: string | null): boolean {
  return code === RECEIVABLES_POLICY_BLOCKED || code === "approval_changed" || code === "approval_required"
    || code === "payment_promised" || code === "stripe_context_unavailable" || code === "customer_email_missing";
}

/**
 * Mock mode writes a durable outbox row. Live mode also writes the row first,
 * so a Resend/database failure leaves an auditable failed delivery instead of
 * an untracked message.
 */
export async function sendEmail(input: SendInput): Promise<SendResult> {
  if (!businessSendEnabled()) {
    return {
      id: BUSINESS_SENDING_DISABLED,
      via: "outbox",
      state: "unknown",
      status: "skipped",
      reason: BUSINESS_SENDING_DISABLED,
    };
  }
  return sendEmailUnlocked(input);
}

async function sendEmailUnlocked(input: SendInput): Promise<SendResult> {
  const to = input.to.trim().toLowerCase();
  if (!isDeliverableEmail(to)) throw new Error("Invalid recipient email");
  const [org] = await db.select().from(orgs).where(eq(orgs.id, input.orgId));
  if (!org) throw new Error("Organization not found");
  if (org.sendingStatus !== "active") {
    throw new Error("Organization sending identity is not verified");
  }
  const [suppressed] = await db
    .select({ id: suppressionList.id })
    .from(suppressionList)
    .where(and(eq(suppressionList.orgId, input.orgId), eq(suppressionList.email, to)))
    .limit(1);
  if (suppressed) {
    throw new TransportSendError("definitely_rejected", "recipient_suppressed");
  }
  const resolved = await resolveSenderIdentity(input.orgId, input.connectionId ?? null, {
    mailboxId: input.mailboxId,
    allowUnvalidatedMailbox: input.allowUnvalidatedMailbox,
  });
  if (!resolved.ok) throw new Error(`Sender identity unavailable: ${resolved.reason}`);
  const identity = resolved.identity;
  const purpose = input.purpose ?? "customer";
  await assertTransportPurpose(purpose, identity);
  const expectedIdentityHash = input.expectedIdentityHash ?? input.sender?.versionHash;
  if (expectedIdentityHash && expectedIdentityHash !== identity.versionHash) {
    throw new SenderIdentityChangedError();
  }
  if (!isDeliverableEmail(identity.replyToEmail)) throw new Error("Invalid verified Reply-To email");
  const at = identity.fromEmail.lastIndexOf("@");
  const fromLocal = at > 0 ? identity.fromEmail.slice(0, at) : "";
  const fromDomain = at > 0 ? identity.fromEmail.slice(at + 1) : "";
  const from = buildFromHeader(identity.fromName, fromLocal, fromDomain);
  const html = input.html;
  const contentHash = createHash("sha256")
    .update(JSON.stringify({
      from,
      replyTo: identity.replyToEmail,
      to,
      subject: input.subject,
      html,
      text: input.text,
      transportKind: identity.transportKind,
      providerAccountId: identity.providerAccountId,
      transportConnectionId: identity.transportConnectionId,
      domainId: identity.domainId,
      identityRevision: identity.identityRevision,
      credentialVersion: identity.credentialVersion,
    }))
    .digest("hex");
  let transportKey: string | null = null;
  if (identity.source === "custom_domain" && identity.domainId) {
    const [domain] = await db.select({ sendingKeyEncrypted: emailSenderDomains.sendingKeyEncrypted })
      .from(emailSenderDomains)
      .where(and(
        eq(emailSenderDomains.id, identity.domainId),
        eq(emailSenderDomains.orgId, input.orgId),
      ))
      .limit(1);
    if (!domain?.sendingKeyEncrypted) throw new Error("Sending key missing");
    transportKey = decrypt(
      domain.sendingKeyEncrypted,
      `${input.orgId}:sending-domain:${identity.domainId}`,
    );
  }

  const mailboxConnectionId = identity.transportKind === "gmail_api"
    || identity.transportKind === "graph"
    || identity.transportKind === "smtp" ? identity.transportConnectionId : null;
  const byoEspConnectionId = identity.transportKind === "byo_esp" ? identity.transportConnectionId : null;
  const snapshot = {
    connectionId: input.connectionId ?? identity.connectionId,
    providerAccountId: identity.providerAccountId,
    senderDomainId: identity.domainId,
    mailboxConnectionId,
    byoEspConnectionId,
    senderSource: identity.source,
    transportKind: identity.transportKind,
    identityRevision: identity.identityRevision,
    credentialVersion: identity.credentialVersion,
    contentHash,
    fromEmail: identity.fromEmail,
    fromName: identity.fromName,
    replyToEmail: identity.replyToEmail,
    subject: input.subject.slice(0, 998).replace(/[\r\n]+/g, " "),
    html,
  };

  async function findExisting() {
    if (!input.idempotencyKey) return undefined;
    const [existing] = await db.select().from(emailOutbox).where(and(
      eq(emailOutbox.orgId, input.orgId), eq(emailOutbox.idempotencyKey, input.idempotencyKey),
    )).limit(1);
    return existing;
  }

  let outboxId: string | undefined;
  let existing = await findExisting();
  if (!existing) {
    const [inserted] = await db.insert(emailOutbox).values({
      ...snapshot, orgId: input.orgId, purpose, toEmail: to,
      status: "sending", idempotencyKey: input.idempotencyKey ?? null, updatedAt: new Date(),
    }).onConflictDoNothing().returning({ id: emailOutbox.id });
    outboxId = inserted?.id;
    if (!outboxId) existing = await findExisting();
  }
  if (existing) {
    if (existing.toEmail !== to || existing.purpose !== purpose) throw new Error("Idempotency snapshot collision");
    const receipt = { id: existing.id, via: "outbox" as const, providerMessageId: existing.providerMessageId };
    if (existing.status === "manual_sent") {
      throw new TransportSendError("definitely_rejected", "already_manually_sent");
    }
    if (["sent", "delivered", "delivery_delayed", "bounced", "complained"].includes(existing.status)) {
      return { ...receipt, state: "accepted", status: "skipped" };
    }
    if (existing.status === "unknown") return { ...receipt, state: "unknown", status: "skipped" };

    const rowUnchanged = and(
      eq(emailOutbox.id, existing.id), eq(emailOutbox.status, existing.status),
      sql`date_trunc('milliseconds', ${emailOutbox.updatedAt}) = ${existing.updatedAt.toISOString()}::timestamptz`,
    );
    const inProgress = { ...receipt, state: "in_progress" as const, status: "in_progress" as const };
    if (existing.status === "sending") {
      if (Date.now() - existing.updatedAt.getTime() < 10 * 60_000) return inProgress;
      const expired = await db.update(emailOutbox).set({
        status: "unknown", error: "delivery_lease_expired", updatedAt: new Date(),
      }).where(rowUnchanged).returning({ id: emailOutbox.id });
      return expired.length ? { ...receipt, state: "unknown", status: "skipped" } : inProgress;
    }
    if (existing.status !== "queued" && existing.status !== "failed") {
      throw new TransportSendError("definitely_rejected", "delivery_not_retryable");
    }

    const history = await db.select({
      state: emailDeliveryAttempts.state, retryAt: emailDeliveryAttempts.retryAt, code: emailDeliveryAttempts.errorCode,
    }).from(emailDeliveryAttempts).where(eq(emailDeliveryAttempts.outboxId, existing.id))
      .orderBy(sql`${emailDeliveryAttempts.attemptNo} desc`);
    if (history.some(({ state }) => state !== "definitely_rejected")) {
      return { ...receipt, state: "unknown", status: "skipped" };
    }
    const latest = history[0];
    if (latest?.retryAt && latest.retryAt.getTime() > Date.now()) {
      throw new TransportSendError("definitely_rejected", "delivery_retry_deferred", latest.retryAt);
    }
    const changed = existing.contentHash !== contentHash;
    if (changed && (!input.beforeDispatch || history.length === 0)) throw new Error("Idempotency snapshot collision");
    if (latest && !latest.retryAt && !changed && !isLocallyBlockedDelivery(latest.code)) {
      throw new TransportSendError("definitely_rejected", "delivery_not_retryable");
    }
    const claimed = await db.update(emailOutbox).set({
      ...(changed ? snapshot : {}), status: "sending", error: null, updatedAt: new Date(),
    }).where(rowUnchanged).returning({ id: emailOutbox.id });
    if (claimed.length === 0) return inProgress;
    outboxId = existing.id;
  }
  if (!outboxId) throw new Error("Outbox insert failed");

  let budgetReservation: Extract<SendingBudgetReservation, { ok: true }>["reservation"] = null;
  const [priorAttempt] = await db.select({ state: emailDeliveryAttempts.state })
    .from(emailDeliveryAttempts)
    .where(eq(emailDeliveryAttempts.outboxId, outboxId))
    .orderBy(sql`${emailDeliveryAttempts.createdAt} desc`)
    .limit(1);
  const [attemptCountRow] = await db.select({
    count: sql<number>`count(*)::int`,
  }).from(emailDeliveryAttempts).where(eq(emailDeliveryAttempts.outboxId, outboxId));
  const attemptNo = Number(attemptCountRow?.count ?? 0) + 1;
  const alreadyCounted = priorAttempt && ["pending", "accepted", "unknown"].includes(priorAttempt.state);
  if (input.countAgainstBudget !== false && !alreadyCounted) {
    const tier = (await getOrgTier(input.orgId)).tier;
    const budget = await reserveSendingBudget({
      orgId: input.orgId,
      tierId: tier.id as "starter" | "growth" | "scale" | "trial" | "read_only",
      recipient: to,
    });
    if (!budget.ok) {
      await db.update(emailOutbox).set({
        status: "failed",
        error: `sending_budget_${budget.reason}`,
        updatedAt: new Date(),
      }).where(eq(emailOutbox.id, outboxId));
      throw new SendingBudgetBlockedError(budget.reason);
    }
    budgetReservation = budget.reservation;
  }

  const attemptToken = randomUUID();
  const [attempt] = await db.insert(emailDeliveryAttempts).values({
    orgId: input.orgId,
    outboxId,
    mailboxConnectionId,
    byoEspConnectionId,
    transportKind: identity.transportKind,
    providerAccountId: identity.providerAccountId,
    identityRevision: identity.identityRevision,
    credentialVersion: identity.credentialVersion,
    state: "pending",
    attemptNo,
    leaseToken: attemptToken,
    leaseExpiresAt: new Date(Date.now() + 10 * 60_000),
    workerId: "inline",
  }).returning({ id: emailDeliveryAttempts.id });

  const immutableMail: ImmutableMail = {
    orgId: input.orgId,
    outboxId,
    deliveryId: outboxId,
    to,
    subject: input.subject,
    html,
    text: input.text,
    fromEmail: identity.fromEmail,
    fromName: identity.fromName,
    replyToEmail: identity.replyToEmail,
    identityRevision: identity.identityRevision,
    credentialVersion: identity.credentialVersion,
    contentHash,
    transportKind: identity.transportKind as TransportKind,
    transportConnectionId: identity.transportConnectionId,
    providerAccountId: identity.providerAccountId,
    purpose,
    allowUnvalidated: input.allowUnvalidatedMailbox,
  };

  let result;
  try {
    result = await dispatchTransport({
      mail: immutableMail,
      identity,
      idempotencyKey: input.idempotencyKey
        ? `oweline:${createHash("sha256").update(`${input.orgId}:${input.idempotencyKey}:${contentHash}`).digest("hex")}`
        : undefined,
      managedEspApiKey: transportKey ?? process.env.RESEND_API_KEY,
      beforeDispatch: input.beforeDispatch,
    });
  } catch (error) {
    const state = error instanceof TransportSendError ? error.state : "unknown";
    const code = error instanceof TransportSendError ? error.code : "provider_result_unknown";
    await db.update(emailDeliveryAttempts).set({
      state,
      errorCode: code,
      retryAt: error instanceof TransportSendError ? error.retryAt ?? null : null,
      completedAt: new Date(),
      leaseExpiresAt: null,
    }).where(eq(emailDeliveryAttempts.id, attempt.id));
    await db.update(emailOutbox).set({
      status: state === "unknown" ? "unknown" : "failed",
      error: code.slice(0, 500),
      updatedAt: new Date(),
    }).where(eq(emailOutbox.id, outboxId));
    if (state === "definitely_rejected" && budgetReservation) {
      await releaseSendingBudget({ orgId: input.orgId, reservation: budgetReservation });
    }
    throw error instanceof TransportSendError
      ? error
      : new TransportSendError("unknown", code);
  }

  const providerMessageId = result.providerMessageId ?? null;
  if (input.purpose === "customer") {
    await recordReceivablesEvent({ event: "followup_sent", orgId: input.orgId, dedupeKey: outboxId });
  }
  try {
    await db.update(emailDeliveryAttempts).set({
      state: "accepted",
      providerMessageId,
      completedAt: new Date(),
      leaseExpiresAt: null,
    }).where(eq(emailDeliveryAttempts.id, attempt.id));
  } catch (error) {
    console.error("[email-send] accepted attempt could not be persisted", {
      outboxId,
      message: error instanceof Error ? error.message.slice(0, 200) : "attempt_persistence_failed",
    });
  }
  try {
    await db.update(emailOutbox).set({
      status: "sent",
      providerMessageId,
      error: null,
      updatedAt: new Date(),
    }).where(eq(emailOutbox.id, outboxId));
  } catch (error) {
    // The provider already accepted the message. A local bookkeeping failure
    // must not be relabeled as a provider failure or trigger a second send.
    console.error("[email-send] accepted delivery could not be persisted", {
      outboxId,
      message: error instanceof Error ? error.message.slice(0, 200) : "persistence_failed",
    });
  }

  return {
    ...result,
    id: outboxId,
    providerMessageId,
  };
}
