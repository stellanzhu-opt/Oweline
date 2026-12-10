import crypto from "node:crypto";
import { and, asc, eq, lte } from "drizzle-orm";
import { db } from "@/db";
import type { DbExecutor } from "@/db/executor";
import { webhookDeliveries, webhookEndpoints } from "@/db/schema";
import { decryptCredential, encryptCredential } from "@/lib/stripe/byo-key";
import { validateWebhookUrl } from "./url-guard";
import { postWebhook } from "./https-request";
import { getOrgTier } from "@/lib/plans/plan";
import { BUSINESS_SENDING_DISABLED, businessSendEnabled } from "@/lib/ops-switches";

export const WEBHOOK_EVENTS = [
  "invoice.paid",
  "invoice.dispute_opened",
  "dunning.paused",
  "approval.created",
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENTS)[number];

export const MAX_DELIVERY_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [60_000, 300_000]; // after attempt 1 and 2

export function signWebhookPayload(secret: string, timestamp: number, body: string): string {
  const digest = crypto.createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  return `sha256=${digest}`;
}

export function generateWebhookSecret(): string {
  return `whsec_${crypto.randomBytes(24).toString("base64url")}`;
}

export function encryptWebhookSecret(secret: string, orgId: string): string {
  return encryptCredential(secret, orgId);
}

export function decryptWebhookSecret(payload: string, orgId: string): string {
  return decryptCredential(payload, orgId);
}

/**
 * Fan-out: creates one delivery row per endpoint subscribed to the event.
 * Never throws — a webhook must not break billing or dunning.
 */
export async function enqueueWebhookEvent(
  orgId: string,
  type: WebhookEventType,
  data: Record<string, unknown>,
): Promise<number> {
  // While business sending is paused no outbound job is queued either. A
  // pending row that can never be delivered would only accumulate and would
  // contradict the published retention policy.
  if (!businessSendEnabled()) {
    return 0;
  }
  try {
    const { tier } = await getOrgTier(orgId);
    if (!tier.outboundWebhooks) return 0;
    return await enqueueEligibleWebhookEvent(db, orgId, type, data);
  } catch (error) {
    console.error("[webhook] enqueue failed:", error);
    return 0;
  }
}

/** Write fan-out inside the caller's transaction after checking org entitlement. */
export async function enqueueEligibleWebhookEvent(
  executor: DbExecutor, orgId: string, type: WebhookEventType, data: Record<string, unknown>,
): Promise<number> {
  if (!businessSendEnabled()) return 0;
  const endpoints = await executor
    .select({ id: webhookEndpoints.id, events: webhookEndpoints.events })
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.orgId, orgId), eq(webhookEndpoints.enabled, true)));
  const subscribed = endpoints.filter((endpoint) => (endpoint.events ?? []).includes(type));
  if (subscribed.length === 0) return 0;

  const payload = { id: crypto.randomUUID(), type, createdAt: new Date().toISOString(), data };
  await executor.insert(webhookDeliveries).values(subscribed.map((endpoint) => ({
    endpointId: endpoint.id,
    orgId,
    eventType: type,
    payload,
    status: "pending",
    nextAttemptAt: new Date(),
  })));
  return subscribed.length;
}

export interface DeliveryOutcome {
  attempted: number;
  delivered: number;
  retried: number;
  failed: number;
  reason?: string;
}

/**
 * Delivers due webhook jobs. The URL is re-validated on every attempt because a
 * hostname can be re-pointed at a private address after creation.
 */
export async function deliverPendingWebhooks(now = new Date(), limit = 50): Promise<DeliveryOutcome> {
  const outcome: DeliveryOutcome = { attempted: 0, delivered: 0, retried: 0, failed: 0 };
  if (!businessSendEnabled()) {
    return { ...outcome, reason: BUSINESS_SENDING_DISABLED };
  }
  const due = await db
    .select({
      delivery: webhookDeliveries,
      endpoint: webhookEndpoints,
    })
    .from(webhookDeliveries)
    .innerJoin(webhookEndpoints, eq(webhookEndpoints.id, webhookDeliveries.endpointId))
    .where(and(
      eq(webhookDeliveries.status, "pending"),
      lte(webhookDeliveries.nextAttemptAt, now),
      eq(webhookEndpoints.enabled, true),
    ))
    .orderBy(asc(webhookDeliveries.nextAttemptAt))
    .limit(limit);

  for (const { delivery, endpoint } of due) {
    outcome.attempted++;
    const { tier } = await getOrgTier(delivery.orgId);
    if (!tier.outboundWebhooks) {
      await db.update(webhookDeliveries).set({
        status: "failed",
        lastError: "plan_entitlement_required",
      }).where(eq(webhookDeliveries.id, delivery.id));
      outcome.failed++;
      continue;
    }
    const guard = await validateWebhookUrl(endpoint.url);
    if (!guard.ok) {
      await db.update(webhookDeliveries).set({
        status: "failed",
        attempts: delivery.attempts + 1,
        lastError: `url_rejected:${guard.reason}`,
      }).where(eq(webhookDeliveries.id, delivery.id));
      outcome.failed++;
      continue;
    }

    const body = JSON.stringify(delivery.payload);
    const timestamp = Math.floor(Date.now() / 1000);
    let error: string | null = null;
    try {
      const secret = decryptWebhookSecret(endpoint.secretEncrypted, endpoint.orgId);
      const response = await postWebhook(guard, {
        "content-type": "application/json",
        "user-agent": "Oweline-Webhooks/1.0",
        "x-oweline-signature": signWebhookPayload(secret, timestamp, body),
        "x-oweline-timestamp": String(timestamp),
        "x-oweline-event": delivery.eventType,
      }, body);
      if (!response.ok) error = `http_${response.status}`;
    } catch (fetchError) {
      error = fetchError instanceof Error ? fetchError.message.slice(0, 200) : "delivery_failed";
    }

    if (!error) {
      await db.update(webhookDeliveries).set({
        status: "delivered",
        attempts: delivery.attempts + 1,
        deliveredAt: new Date(),
        lastError: null,
      }).where(eq(webhookDeliveries.id, delivery.id));
      await db.update(webhookEndpoints).set({ lastDeliveryAt: new Date(), lastError: null }).where(eq(webhookEndpoints.id, endpoint.id));
      outcome.delivered++;
      continue;
    }

    const attempts = delivery.attempts + 1;
    const exhausted = attempts >= MAX_DELIVERY_ATTEMPTS;
    await db.update(webhookDeliveries).set({
      status: exhausted ? "failed" : "pending",
      attempts,
      lastError: error,
      nextAttemptAt: exhausted
        ? delivery.nextAttemptAt
        : new Date(now.getTime() + (RETRY_DELAYS_MS[attempts - 1] ?? 300_000)),
    }).where(eq(webhookDeliveries.id, delivery.id));
    await db.update(webhookEndpoints).set({ lastError: error }).where(eq(webhookEndpoints.id, endpoint.id));
    if (exhausted) outcome.failed++;
    else outcome.retried++;
  }
  return outcome;
}
