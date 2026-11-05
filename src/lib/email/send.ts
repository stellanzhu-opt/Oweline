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
import { releaseSendingBudget, reserveSendingBudget, type SendingBudgetReservation } from "./sending-budget";
import {
  buildFromHeader,
  resolveSenderIdentity,
  type ResolvedSenderIdentity,
} from "./sending-identity";
import {
  TransportSendError,
  type ImmutableMail,
  type SendResult,
  type TransportKind,
} from "./transport";
import { dispatchTransport } from "./transport-router";
import { BUSINESS_SENDING_DISABLED, businessSendEnabled } from "@/lib/ops-switches";

export { TransportSendError, type SendResult } from "./transport";

export interface SendInput {
  orgId: string;
  to: string;
  subject: string;
  html: string;
  connectionId?: string | null;
  sender?: ResolvedSenderIdentity;
  expectedIdentityHash?: string;
  mailboxId?: string;
  allowUnvalidatedMailbox?: boolean;
  countAgainstBudget?: boolean;
  purpose?: "customer" | "test" | "system";
  /** Stable key for retry-safe sends. The same key skips an already-sent row. */
  idempotencyKey?: string;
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

  let outboxId: string | undefined;
  if (input.idempotencyKey) {
    const [existing] = await db
      .select({
        id: emailOutbox.id,
        orgId: emailOutbox.orgId,
        toEmail: emailOutbox.toEmail,
        status: emailOutbox.status,
        contentHash: emailOutbox.contentHash,
        fromEmail: emailOutbox.fromEmail,
        replyToEmail: emailOutbox.replyToEmail,
        transportKind: emailOutbox.transportKind,
        identityRevision: emailOutbox.identityRevision,
        providerMessageId: emailOutbox.providerMessageId,
        updatedAt: emailOutbox.updatedAt,
      })
      .from(emailOutbox)
      .where(and(
        eq(emailOutbox.orgId, input.orgId),
        eq(emailOutbox.idempotencyKey, input.idempotencyKey),
      ))
      .limit(1);
    if (existing && (
      existing.orgId !== input.orgId
      || existing.toEmail !== to
      || existing.contentHash !== contentHash
      || existing.fromEmail?.toLowerCase() !== identity.fromEmail.toLowerCase()
      || existing.replyToEmail?.toLowerCase() !== identity.replyToEmail.toLowerCase()
      || existing.transportKind !== identity.transportKind
      || existing.identityRevision !== identity.identityRevision
    )) {
      throw new Error("Idempotency snapshot collision");
    }
    if (existing?.status === "sent") {
      return {
        id: existing.id,
        via: process.env.RESEND_MODE === "live" ? "resend" : "outbox",
        state: "accepted",
        status: "skipped",
        providerMessageId: existing.providerMessageId,
      };
    }
    // A concurrent worker owns a fresh row. After the lease expires, retry
    // with the same provider idempotency key so a crash cannot permanently
    // mark an unsent email as delivered.
    if (existing?.status === "sending") {
      if (Date.now() - existing.updatedAt.getTime() < 10 * 60_000) {
        return { id: existing.id, via: "outbox", state: "in_progress", status: "in_progress", providerMessageId: existing.providerMessageId };
      }
      const expired = await db.update(emailOutbox).set({
        status: "unknown",
        error: "delivery_lease_expired",
        updatedAt: new Date(),
      }).where(and(
        eq(emailOutbox.id, existing.id),
        eq(emailOutbox.status, "sending"),
        eq(emailOutbox.updatedAt, existing.updatedAt),
      )).returning({ id: emailOutbox.id });
      if (expired.length === 0) {
        return { id: existing.id, via: "outbox", state: "in_progress", status: "in_progress", providerMessageId: existing.providerMessageId };
      }
      return {
        id: existing.id,
        via: "outbox",
        state: "unknown",
        status: "skipped",
        providerMessageId: existing.providerMessageId,
      };
    }
    if (existing?.status === "unknown") {
      return {
        id: existing.id,
        via: "outbox",
        state: "unknown",
        status: "skipped",
        providerMessageId: existing.providerMessageId,
      };
    }
    if (existing) {
      const claimed = await db
        .update(emailOutbox)
        .set({ status: "sending", error: null, updatedAt: new Date() })
        .where(and(
          eq(emailOutbox.id, existing.id),
          eq(emailOutbox.status, existing.status),
        ))
        .returning({ id: emailOutbox.id });
      if (claimed.length === 0) {
        return { id: existing.id, via: "outbox", state: "in_progress", status: "in_progress", providerMessageId: existing.providerMessageId };
      }
      outboxId = existing.id;
    }
  }

  if (!outboxId) {
    const [row] = await db
      .insert(emailOutbox)
      .values({
        orgId: input.orgId,
        connectionId: input.connectionId ?? identity.connectionId,
        providerAccountId: identity.providerAccountId,
        senderDomainId: identity.domainId,
        mailboxConnectionId: identity.transportKind === "gmail_api"
          || identity.transportKind === "graph"
          || identity.transportKind === "smtp"
          ? identity.transportConnectionId
          : null,
        byoEspConnectionId: identity.transportKind === "byo_esp"
          ? identity.transportConnectionId
          : null,
        senderSource: identity.source,
        transportKind: identity.transportKind,
        identityRevision: identity.identityRevision,
        credentialVersion: identity.credentialVersion,
        purpose: input.purpose ?? "customer",
        contentHash,
        fromEmail: identity.fromEmail,
        fromName: identity.fromName,
        replyToEmail: identity.replyToEmail,
        toEmail: to,
        subject: input.subject.slice(0, 998).replace(/[\r\n]+/g, " "),
        html,
        status: "sending",
        idempotencyKey: input.idempotencyKey ?? null,
      })
      .onConflictDoNothing()
      .returning({ id: emailOutbox.id });
    if (row) {
      outboxId = row.id;
    } else if (input.idempotencyKey) {
      const [existing] = await db
        .select({
          id: emailOutbox.id,
          orgId: emailOutbox.orgId,
          toEmail: emailOutbox.toEmail,
          status: emailOutbox.status,
          contentHash: emailOutbox.contentHash,
          fromEmail: emailOutbox.fromEmail,
          replyToEmail: emailOutbox.replyToEmail,
          transportKind: emailOutbox.transportKind,
          identityRevision: emailOutbox.identityRevision,
          providerMessageId: emailOutbox.providerMessageId,
          updatedAt: emailOutbox.updatedAt,
        })
        .from(emailOutbox)
        .where(and(
          eq(emailOutbox.orgId, input.orgId),
          eq(emailOutbox.idempotencyKey, input.idempotencyKey),
        ))
        .limit(1);
      if (!existing) throw new Error("Idempotent outbox insert failed");
      if (
        existing.orgId !== input.orgId
        || existing.toEmail !== to
        || existing.contentHash !== contentHash
        || existing.fromEmail?.toLowerCase() !== identity.fromEmail.toLowerCase()
        || existing.replyToEmail?.toLowerCase() !== identity.replyToEmail.toLowerCase()
        || existing.transportKind !== identity.transportKind
        || existing.identityRevision !== identity.identityRevision
      ) {
        throw new Error("Idempotency snapshot collision");
      }
      if (existing.status === "unknown") {
        return {
          id: existing.id,
          via: "outbox",
          state: "unknown",
          status: "skipped",
          providerMessageId: existing.providerMessageId,
        };
      }
      if (existing.status === "sent") {
        return { id: existing.id, via: "outbox", state: "accepted", status: "skipped", providerMessageId: existing.providerMessageId };
      }
      if (existing.status === "sending") {
        if (Date.now() - existing.updatedAt.getTime() < 10 * 60_000) {
          return { id: existing.id, via: "outbox", state: "in_progress", status: "in_progress", providerMessageId: existing.providerMessageId };
        }
        const expired = await db.update(emailOutbox).set({
          status: "unknown",
          error: "delivery_lease_expired",
          updatedAt: new Date(),
        }).where(and(
          eq(emailOutbox.id, existing.id),
          eq(emailOutbox.status, "sending"),
          eq(emailOutbox.updatedAt, existing.updatedAt),
        )).returning({ id: emailOutbox.id });
        if (expired.length === 0) {
          return { id: existing.id, via: "outbox", state: "in_progress", status: "in_progress", providerMessageId: existing.providerMessageId };
        }
        return {
          id: existing.id,
          via: "outbox",
          state: "unknown",
          status: "skipped",
          providerMessageId: existing.providerMessageId,
        };
      } else {
        const claimed = await db.update(emailOutbox).set({
          status: "sending",
          error: null,
          updatedAt: new Date(),
        }).where(and(
          eq(emailOutbox.id, existing.id),
          eq(emailOutbox.status, existing.status),
        )).returning({ id: emailOutbox.id });
        if (claimed.length === 0) {
          return { id: existing.id, via: "outbox", state: "in_progress", status: "in_progress", providerMessageId: existing.providerMessageId };
        }
      }
      outboxId = existing.id;
    }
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

  const mailboxConnectionId = identity.transportKind === "gmail_api"
    || identity.transportKind === "graph"
    || identity.transportKind === "smtp"
    ? identity.transportConnectionId
    : null;
  const byoEspConnectionId = identity.transportKind === "byo_esp"
    ? identity.transportConnectionId
    : null;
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
    fromEmail: identity.fromEmail,
    fromName: identity.fromName,
    replyToEmail: identity.replyToEmail,
    identityRevision: identity.identityRevision,
    credentialVersion: identity.credentialVersion,
    contentHash,
    transportKind: identity.transportKind as TransportKind,
    transportConnectionId: identity.transportConnectionId,
    providerAccountId: identity.providerAccountId,
    allowUnvalidated: input.allowUnvalidatedMailbox,
  };

  let result;
  try {
    result = await dispatchTransport({
      mail: immutableMail,
      identity,
      idempotencyKey: input.idempotencyKey,
      managedEspApiKey: transportKey ?? process.env.RESEND_API_KEY,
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
