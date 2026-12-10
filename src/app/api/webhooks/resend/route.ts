import { NextRequest, NextResponse } from "next/server";
import { Webhook } from "svix";
import { z } from "zod";
import { and, eq, sql } from "drizzle-orm";
import { db, getReadyDb } from "@/db";
import { emailDeliveries, emailOutbox, orgs, providerEvents, suppressionList } from "@/db/schema";
import { readCappedBody } from "@/lib/security/http";
import { recordSecurityEvent } from "@/lib/security/events";
import { insertReceivablesEvent } from "@/lib/receivables-telemetry";
import { getMerchantProviderAccount } from "@/lib/email/provider-policy";
import {
  isHardBounce,
  isSoftBounce,
  shouldAdvanceDeliveryStatus,
} from "@/lib/email/webhook-state";

const resendWebhookSchema = z.object({
  type: z.string(),
  created_at: z.string().optional(),
  data: z.object({
    email_id: z.string().min(1),
    bounce: z.object({ message: z.string().nullish(), type: z.string().nullish() }).nullish(),
  }),
});

const STATUS_BY_EVENT: Record<string, string> = {
  "email.sent": "sent",
  "email.delivered": "delivered",
  "email.delivery_delayed": "delivery_delayed",
  "email.bounced": "bounced",
  "email.complained": "complained",
  "email.failed": "failed",
};

export async function POST(req: NextRequest) {
  if (process.env.RESEND_MODE !== "live" || (process.env.NODE_ENV === "production" && !process.env.RESEND_WEBHOOK_SECRET)) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "webhook_not_configured" }, { status: 503 });

  let raw: string;
  try {
    raw = await readCappedBody(req, 256 * 1024);
  } catch {
    return NextResponse.json({ error: "payload_too_large" }, { status: 413 });
  }
  try {
    new Webhook(secret).verify(raw, {
      "svix-id": req.headers.get("svix-id") ?? "",
      "svix-timestamp": req.headers.get("svix-timestamp") ?? "",
      "svix-signature": req.headers.get("svix-signature") ?? "",
    });
  } catch {
    return NextResponse.json({ error: "invalid_signature" }, { status: 400 });
  }
  let event: z.infer<typeof resendWebhookSchema>;
  try {
    event = resendWebhookSchema.parse(JSON.parse(raw));
  } catch {
    return NextResponse.json({ error: "unsupported_event" }, { status: 400 });
  }
  const eventId = req.headers.get("svix-id");
  const status = Object.hasOwn(STATUS_BY_EVENT, event.type) ? STATUS_BY_EVENT[event.type] : undefined;
  const messageId = event.data.email_id;
  if (!eventId || !status) {
    return NextResponse.json({ error: "unsupported_event" }, { status: 400 });
  }

  await getReadyDb();
  const providerAccount = await getMerchantProviderAccount();
  if (!providerAccount) return NextResponse.json({ error: "provider_account_missing" }, { status: 503 });
  const claimUntil = new Date(Date.now() + 5 * 60_000);
  const inserted = await db.insert(providerEvents).values({
    provider: "resend",
    providerAccountId: providerAccount.id,
    providerEventId: eventId,
    type: event.type,
    status: "processing",
    nextAttemptAt: claimUntil,
  }).onConflictDoNothing().returning({ id: providerEvents.id, attempts: providerEvents.attempts });

  if (inserted.length === 0) {
    const [existing] = await db
      .select({
        id: providerEvents.id,
        processedAt: providerEvents.processedAt,
        status: providerEvents.status,
        attempts: providerEvents.attempts,
        createdAt: providerEvents.createdAt,
        nextAttemptAt: providerEvents.nextAttemptAt,
      })
      .from(providerEvents)
      .where(and(
        eq(providerEvents.provider, "resend"),
        eq(providerEvents.providerAccountId, providerAccount.id),
        eq(providerEvents.providerEventId, eventId),
      ))
      .limit(1);
    if (existing?.processedAt) return NextResponse.json({ ok: true, duplicate: true });
    if (!existing) return NextResponse.json({ error: "ledger_race" }, { status: 409 });
    if (existing.status === "processing" &&
      (existing.nextAttemptAt?.getTime() ?? existing.createdAt.getTime() + 5 * 60_000) > Date.now()) {
      return NextResponse.json({ error: "processing" }, { status: 409 });
    }
    if (existing.attempts >= 10) {
      await db.update(providerEvents).set({
        status: "dead_letter",
        lastError: existing.status === "processing" ? "processing_lease_expired" : "retry_limit_exceeded",
        nextAttemptAt: null,
      }).where(and(eq(providerEvents.id, existing.id), eq(providerEvents.attempts, existing.attempts),
        eq(providerEvents.status, existing.status)));
      return NextResponse.json({ error: "dead_letter" }, { status: 409 });
    }

    const retryable = existing.status === "failed"
      || (existing.status === "processing" && existing.createdAt.getTime() <= Date.now() - 5 * 60_000);
    if (!retryable) return NextResponse.json({ error: "not_retryable" }, { status: 409 });
    const retryWhere = existing.status === "processing"
      ? and(
          eq(providerEvents.id, existing.id),
          eq(providerEvents.status, "processing"),
          eq(providerEvents.attempts, existing.attempts),
        )
      : and(
          eq(providerEvents.id, existing.id),
          eq(providerEvents.status, "failed"),
          eq(providerEvents.attempts, existing.attempts),
        );
    const retried = await db.update(providerEvents).set({
      status: "processing",
      attempts: existing.attempts + 1,
      processedAt: null,
      nextAttemptAt: claimUntil,
      lastError: null,
    }).where(retryWhere).returning({ id: providerEvents.id, attempts: providerEvents.attempts });
    if (retried.length === 0) return NextResponse.json({ error: "processing" }, { status: 409 });
    inserted.push(retried[0]);
  }

  const ownedClaim = and(eq(providerEvents.id, inserted[0].id), eq(providerEvents.status, "processing"),
    eq(providerEvents.attempts, inserted[0].attempts));
  try {
    const result = await db.transaction(async (tx) => {
      const [claim] = await tx.select({ id: providerEvents.id }).from(providerEvents).where(ownedClaim).for("update");
      if (!claim) return { state: "claim_lost" } as const;
      const [delivery] = await tx
        .select()
        .from(emailDeliveries)
        .where(and(
          eq(emailDeliveries.providerAccountId, providerAccount.id),
          eq(emailDeliveries.providerMessageId, messageId),
        ))
        .limit(1).for("update");
      if (!delivery) {
        // Provider webhooks can arrive before sendEmail has persisted the accepted
        // result. Keep the signed event retryable instead of marking it processed
        // and permanently losing delivery/bounce/complaint state.
        await tx.update(providerEvents).set({
          status: "failed",
          lastError: "provider_message_pending_match",
          nextAttemptAt: new Date(Date.now() + 5 * 60_000),
        }).where(ownedClaim);
        return { state: "pending_match" } as const;
      }
      const bounceType = event.data?.bounce?.type ?? null;
      const hardBounce = isHardBounce({ status, bounceType });
      const softBounce = isSoftBounce({ status, bounceType });
      const effectiveStatus = softBounce ? "delivery_delayed" : status;
      const terminalFailure = hardBounce || status === "complained";
      const eventError = event.data?.bounce?.message?.slice(0, 500)
        ?? (softBounce ? "temporary_delivery_failure" : terminalFailure ? event.type : null);
      const receivedAt = new Date();
      const authoredAt = typeof event.created_at === "string" ? new Date(event.created_at) : null;
      const deliveryOccurredAt = authoredAt && Number.isFinite(authoredAt.getTime())
        && authoredAt.getTime() <= receivedAt.getTime() + 5 * 60_000 ? authoredAt : receivedAt;

      if (shouldAdvanceDeliveryStatus(delivery.status, effectiveStatus)) {
        await tx.update(emailDeliveries).set({
          status: effectiveStatus,
          error: terminalFailure || softBounce ? eventError : null,
          updatedAt: new Date(),
        }).where(and(
          eq(emailDeliveries.providerAccountId, providerAccount.id),
          eq(emailDeliveries.providerMessageId, messageId),
        ));
        await tx.update(emailOutbox).set({
          status: effectiveStatus,
          error: terminalFailure || softBounce ? eventError : null,
          updatedAt: new Date(),
        }).where(and(
          eq(emailOutbox.providerAccountId, providerAccount.id),
          eq(emailOutbox.providerMessageId, messageId),
        ));
      }

      if (effectiveStatus === "delivered") {
        await tx.update(emailDeliveries).set({
          deliveredAt: sql`least(${emailDeliveries.deliveredAt}, ${deliveryOccurredAt.toISOString()}::timestamptz)`,
        }).where(eq(emailDeliveries.id, delivery.id));
        await insertReceivablesEvent(tx, { event: "followup_delivered", orgId: delivery.orgId, dedupeKey: delivery.id }, deliveryOccurredAt);
      }

      if (terminalFailure) {
        await tx.insert(suppressionList).values({
          orgId: delivery.orgId,
          email: delivery.recipientNorm,
          reason: status === "complained" ? "complained" : "bounced",
        }).onConflictDoUpdate({
          target: [suppressionList.orgId, suppressionList.email],
          set: { reason: status === "complained" ? "complained"
            : sql`case when ${suppressionList.reason} = 'complained' then 'complained' else 'bounced' end` },
        });
        if (status === "complained") {
          await tx.update(orgs).set({
            sendingStatus: "complaint_suspended",
            sendingSuspendedAt: new Date(),
            sendingSuspendedReason: "spam_complaint_review",
          }).where(eq(orgs.id, delivery.orgId));
        }
      }

      await tx.update(providerEvents).set({
        status: "processed",
        processedAt: new Date(),
        lastError: null,
        nextAttemptAt: null,
      }).where(ownedClaim);
      return { state: "processed", suspendedOrgId: terminalFailure ? delivery.orgId : null } as const;
    });
    if (result.state === "claim_lost") return NextResponse.json({ error: "processing" }, { status: 409 });
    if (result.state === "pending_match") return NextResponse.json({ error: "provider_message_pending_match" }, { status: 503 });
    if (result.suspendedOrgId) await recordSecurityEvent({
      type: "email.sending_suspended", orgId: result.suspendedOrgId, metadata: { reason: status, provider: "resend" },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : "processing_failed";
    await db.update(providerEvents).set({
      status: "failed",
      lastError: message,
      nextAttemptAt: new Date(Date.now() + 5 * 60_000),
    }).where(ownedClaim);
    console.error(`[resend-webhook] ${message}`);
    return NextResponse.json({ error: "processing_failed" }, { status: 500 });
  }
}
