import { createHash, randomUUID } from "node:crypto";
import { and, asc, count, eq, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import { db } from "@/db";
import type { DbExecutor } from "@/db/executor";
import { stripeConnections, stripeEvents } from "@/db/schema";
import { activeConnectionSnapshot } from "./connection-sync";
import { expectedStripeLivemode } from "./mode";
import { connectionClient, refreshStripeInvoice, resolveStripeDisputeInvoice } from "./live";
import { stripeLivemodeMatches } from "./mode";

const INVOICE_EVENTS = new Set([
  "invoice.payment_failed", "invoice.payment_action_required", "invoice.payment_succeeded",
  "invoice.payment_attempt_required", "invoice.paid", "invoice.updated", "invoice.voided",
  "invoice.marked_uncollectible", "invoice.overpaid",
]);
const DISPUTE_EVENTS = new Set(["charge.dispute.created", "charge.dispute.closed"]);
const CREDIT_EVENTS = new Set(["credit_note.created", "credit_note.updated", "credit_note.voided"]);
const PAYMENT_EVENT = "invoice_payment.paid";

function relatedPrefix(type: string) {
  if (DISPUTE_EVENTS.has(type)) return "dp_";
  if (CREDIT_EVENTS.has(type)) return "cn_";
  if (type === PAYMENT_EVENT) return "inpay_";
  return "in_";
}

async function resolveLedgerInvoice(connection: Connection, type: string, objectId: string): Promise<string | null> {
  if (!CREDIT_EVENTS.has(type) && type !== PAYMENT_EVENT) return objectId;
  const { stripe, requestOptions } = connectionClient(connection);
  const object = type === PAYMENT_EVENT
    ? await stripe.invoicePayments.retrieve(objectId, {}, requestOptions)
    : await stripe.creditNotes.retrieve(objectId, {}, requestOptions);
  if (object.id !== objectId || !stripeLivemodeMatches(object.livemode)) return null;
  return typeof object.invoice === "string" ? object.invoice : object.invoice?.id ?? null;
}
const LEASE_MS = 5 * 60_000;
const MAX_ATTEMPTS = 8;
const MAX_BATCH = 20;
const DRAIN_MS = 15_000;

type Connection = typeof stripeConnections.$inferSelect;
type EventRow = typeof stripeEvents.$inferSelect;
type VerifiedMerchantEvent = {
  id: string;
  type: string;
  account: string;
  livemode: boolean;
  apiVersion: string | null;
  created: number;
  data: { object: Record<string, unknown> };
};

export function stripeMerchantEventsEnabled(env = process.env): boolean {
  return ["true", "1", "on"].includes(env.STRIPE_MERCHANT_EVENTS_ENABLED?.trim().toLowerCase() ?? "");
}

function connectionFingerprint(connection: Connection): string {
  return createHash("sha256").update(JSON.stringify([
    connection.id, connection.orgId, connection.stripeAccountId, connection.scope,
    connection.accessTokenEncrypted, connection.webhookSecretEncrypted,
  ])).digest("hex");
}

export async function acceptStripeMerchantEvent(connection: Connection, event: VerifiedMerchantEvent) {
  const accountId = connection.stripeAccountId;
  if (!accountId || !event.id || (event.account && event.account !== accountId)
    || event.livemode !== expectedStripeLivemode()) return { state: "mismatch" } as const;
  if (!INVOICE_EVENTS.has(event.type) && !DISPUTE_EVENTS.has(event.type)
    && !CREDIT_EVENTS.has(event.type) && event.type !== PAYMENT_EVENT) return { state: "ignored" } as const;
  const objectId = event.data?.object?.id;
  if (typeof objectId !== "string" || !objectId.startsWith(relatedPrefix(event.type))) {
    return { state: "invalid_object" } as const;
  }

  return db.transaction(async (tx) => {
    const [active] = await tx.select({ id: stripeConnections.id }).from(stripeConnections)
      .where(activeConnectionSnapshot(connection)).for("share");
    if (!active) return { state: "mismatch" } as const;
    const now = new Date();
    const queueData = {
      connectionId: connection.id,
      connectionFingerprint: connectionFingerprint(connection),
      accountId,
      objectId,
      apiVersion: event.apiVersion,
      eventCreatedAt: Number.isFinite(event.created) ? new Date(event.created * 1000) : null,
      nextAttemptAt: now,
      attempts: 0,
      lastError: null,
    };
    const [newEntry] = await tx.insert(stripeEvents).values({
      ...queueData, eventId: event.id, type: event.type, source: "connect", livemode: event.livemode,
    }).onConflictDoNothing().returning({ id: stripeEvents.id });
    if (newEntry) return { state: "queued", id: newEntry.id } as const;

    const [existing] = await tx.select().from(stripeEvents).where(eq(stripeEvents.eventId, event.id)).for("update");
    if (!existing || existing.source !== "connect" || existing.type !== event.type
      || existing.livemode !== event.livemode || (existing.accountId && existing.accountId !== accountId)
      || (existing.connectionId && existing.connectionId !== connection.id)
      || (existing.objectId && existing.objectId !== objectId)) return { state: "mismatch" } as const;
    if (existing.connectionId || existing.processedAt) {
      return { state: "duplicate", id: existing.id, processed: Boolean(existing.processedAt) } as const;
    }
    if (existing.receivedAt.getTime() > now.getTime() - LEASE_MS) return { state: "legacy_pending" } as const;

    // Switch over an abandoned legacy attempt only after its previous lease expires.
    await tx.update(stripeEvents).set(queueData).where(eq(stripeEvents.id, existing.id));
    return { state: "queued", id: existing.id } as const;
  });
}

function dueEvent(now: Date) {
  return and(
    isNotNull(stripeEvents.connectionId), isNull(stripeEvents.processedAt),
    lte(stripeEvents.nextAttemptAt, now),
    or(isNull(stripeEvents.leaseExpiresAt), lte(stripeEvents.leaseExpiresAt, now)),
  );
}

class LostEventLease extends Error {}

function ownedLease(event: EventRow) {
  return and(eq(stripeEvents.id, event.id), eq(stripeEvents.leaseToken, event.leaseToken ?? ""),
    isNull(stripeEvents.processedAt), sql`${stripeEvents.leaseExpiresAt} > clock_timestamp()`);
}

async function finishEvent(tx: DbExecutor, event: EventRow, detail: string | null = null) {
  const [updated] = await tx.update(stripeEvents).set({
    processedAt: new Date(), nextAttemptAt: null, leaseToken: null, leaseExpiresAt: null, lastError: detail,
  }).where(ownedLease(event)).returning({ id: stripeEvents.id });
  if (!updated) throw new LostEventLease();
}

async function commitEvent<T>(event: EventRow, connection: Connection, task: (tx: DbExecutor) => Promise<T>) {
  return db.transaction(async (tx) => {
    // Lock connection first, matching admission and connection deletion.
    const [active] = await tx.select({ id: stripeConnections.id }).from(stripeConnections)
      .where(activeConnectionSnapshot(connection)).for("update");
    if (!active) throw new Error("connection_changed");
    const [owner] = await tx.select({ id: stripeEvents.id }).from(stripeEvents)
      .where(ownedLease(event)).for("update");
    if (!owner) throw new LostEventLease();
    const result = await task(tx);
    if (result && typeof result === "object" && "state" in result && result.state === "partial") {
      const [stillOwned] = await tx.select({ id: stripeEvents.id }).from(stripeEvents).where(ownedLease(event));
      if (!stillOwned) throw new LostEventLease();
      return result;
    }
    await finishEvent(tx, event);
    return result;
  });
}

async function retryEvent(event: EventRow, reason: "refresh_failed" | "payment_context_incomplete") {
  const delay = Math.min(60 * 60_000, 60_000 * 2 ** (event.attempts - 1));
  const [updated] = await db.update(stripeEvents).set({
    leaseToken: null, leaseExpiresAt: null,
    nextAttemptAt: event.attempts >= MAX_ATTEMPTS ? null : new Date(Date.now() + delay),
    lastError: reason,
  }).where(ownedLease(event)).returning({ id: stripeEvents.id });
  return updated ? "failed" : "ignored";
}

export async function processStripeMerchantEvent(id: string): Promise<"processed" | "failed" | "ignored"> {
  const now = new Date();
  const [event] = await db.update(stripeEvents).set({
    leaseToken: randomUUID(), leaseExpiresAt: new Date(now.getTime() + LEASE_MS),
    attempts: sql`${stripeEvents.attempts} + 1`,
  }).where(and(eq(stripeEvents.id, id), dueEvent(now), lt(stripeEvents.attempts, MAX_ATTEMPTS))).returning();
  if (!event || !event.connectionId || !event.objectId) return "ignored";

  try {
    const [connection] = await db.select().from(stripeConnections)
      .where(eq(stripeConnections.id, event.connectionId));
    if (!connection || connection.status !== "active" || event.livemode !== expectedStripeLivemode()
      || event.connectionFingerprint !== connectionFingerprint(connection)) {
      await finishEvent(db, event, "connection_or_mode_changed");
      return "processed";
    }
    const invoiceId = DISPUTE_EVENTS.has(event.type)
      ? await resolveStripeDisputeInvoice(connection, event.objectId)
      : await resolveLedgerInvoice(connection, event.type, event.objectId);
    if (!invoiceId) {
      await finishEvent(db, event, "invoice_unavailable");
      return "processed";
    }
    let committed = false;
    const result = await refreshStripeInvoice(connection, invoiceId, {
      eventType: event.type,
      disputeId: DISPUTE_EVENTS.has(event.type) ? event.objectId : undefined,
      commit: async (task) => {
        const projected = await commitEvent(event, connection, task);
        committed = true;
        return projected;
      },
    });
    if (result.state === "partial") return retryEvent(event, "payment_context_incomplete");
    if (!committed) await finishEvent(db, event);
    return "processed";
  } catch (error) {
    if (error instanceof LostEventLease) return "ignored";
    return retryEvent(event, "refresh_failed");
  }
}

export async function stripeMerchantEventProcessed(id: string): Promise<boolean> {
  const [complete] = await db.select({ id: stripeEvents.id }).from(stripeEvents)
    .where(and(eq(stripeEvents.id, id), isNotNull(stripeEvents.processedAt)));
  return Boolean(complete);
}

export async function drainStripeMerchantEvents() {
  const now = new Date();
  // A worker that dies on its final attempt must still become visibly exhausted.
  await db.update(stripeEvents).set({
    lastError: "lease_expired", nextAttemptAt: null, leaseExpiresAt: null, leaseToken: null,
  }).where(and(dueEvent(now), eq(stripeEvents.attempts, MAX_ATTEMPTS)));
  const due = await db.select({ id: stripeEvents.id }).from(stripeEvents)
    .where(dueEvent(now)).orderBy(asc(stripeEvents.nextAttemptAt)).limit(MAX_BATCH);
  let processed = 0;
  let failed = 0;
  for (const entry of due) {
    if (Date.now() - now.getTime() >= DRAIN_MS) break;
    const outcome = await processStripeMerchantEvent(entry.id);
    if (outcome === "processed") processed++;
    if (outcome === "failed") failed++;
  }
  const [summary] = await db.select({
    pending: count(stripeEvents.nextAttemptAt),
    exhausted: count(sql`case when ${stripeEvents.nextAttemptAt} is null then 1 end`),
  }).from(stripeEvents).where(and(isNotNull(stripeEvents.connectionId), isNull(stripeEvents.processedAt)));
  return { processed, failed, ...summary };
}
