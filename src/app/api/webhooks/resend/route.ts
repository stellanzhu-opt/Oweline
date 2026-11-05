import { NextRequest, NextResponse } from "next/server";
import { Webhook } from "svix";
import { and, eq } from "drizzle-orm";
import { db, getReadyDb } from "@/db";
import { emailDeliveries, emailOutbox, orgs, providerEvents, suppressionList } from "@/db/schema";
import { readCappedBody } from "@/lib/security/http";
import { recordSecurityEvent } from "@/lib/security/events";
import { getMerchantProviderAccount } from "@/lib/email/provider-policy";
import {
  isHardBounce,
  isSoftBounce,
  shouldAdvanceDeliveryStatus,
} from "@/lib/email/webhook-state";

type ResendWebhook = {
  type?: string;
  data?: {
    email_id?: string;
    bounce?: { message?: string; type?: string };
  };
};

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
  let event: ResendWebhook;
  try {
    const verified = new Webhook(secret).verify(raw, {
      "svix-id": req.headers.get("svix-id") ?? "",
      "svix-timestamp": req.headers.get("svix-timestamp") ?? "",
      "svix-signature": req.headers.get("svix-signature") ?? "",
    });
    if (!verified) throw new Error("empty webhook payload");
    event = verified as unknown as ResendWebhook;
  } catch {
    return NextResponse.json({ error: "invalid_signature" }, { status: 400 });
  }
  const eventId = req.headers.get("svix-id");
  const status = event.type ? STATUS_BY_EVENT[event.type] : undefined;
  const messageId = event.data?.email_id;
  if (!eventId || !event.type || !status || !messageId) {
    return NextResponse.json({ error: "unsupported_event" }, { status: 400 });
  }

  await getReadyDb();
  const providerAccount = await getMerchantProviderAccount();
  if (!providerAccount) return NextResponse.json({ error: "provider_account_missing" }, { status: 503 });
  const inserted = await db.insert(providerEvents).values({
    provider: "resend",
    providerAccountId: providerAccount.id,
    providerEventId: eventId,
    type: event.type,
    status: "processing",
  }).onConflictDoNothing().returning({ id: providerEvents.id });

  if (inserted.length === 0) {
    const [existing] = await db
      .select({
        id: providerEvents.id,
        processedAt: providerEvents.processedAt,
        status: providerEvents.status,
        attempts: providerEvents.attempts,
        createdAt: providerEvents.createdAt,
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
    if (existing.status === "processing" && existing.createdAt.getTime() > Date.now() - 5 * 60_000) {
      return NextResponse.json({ error: "processing" }, { status: 409 });
    }
    if (existing.attempts >= 10) {
      await db.update(providerEvents).set({
        status: "dead_letter",
        lastError: existing.status === "processing" ? "processing_lease_expired" : "retry_limit_exceeded",
        nextAttemptAt: null,
      }).where(eq(providerEvents.id, existing.id));
      return NextResponse.json({ error: "dead_letter" }, { status: 409 });
    }

    const retryable = existing.status === "failed"
      || (existing.status === "processing" && existing.createdAt.getTime() <= Date.now() - 5 * 60_000);
    if (!retryable) return NextResponse.json({ error: "not_retryable" }, { status: 409 });
    const retryWhere = existing.status === "processing"
      ? and(
          eq(providerEvents.id, existing.id),
          eq(providerEvents.status, "processing"),
          eq(providerEvents.createdAt, existing.createdAt),
        )
      : and(
          eq(providerEvents.id, existing.id),
          eq(providerEvents.status, "failed"),
        );
    const retried = await db.update(providerEvents).set({
      status: "processing",
      attempts: existing.attempts + 1,
      processedAt: null,
      nextAttemptAt: null,
      lastError: null,
    }).where(retryWhere).returning({ id: providerEvents.id });
    if (retried.length === 0) return NextResponse.json({ error: "processing" }, { status: 409 });
    inserted.push(retried[0]);
  }

  try {
    const [delivery] = await db
      .select()
      .from(emailDeliveries)
      .where(and(
        eq(emailDeliveries.providerAccountId, providerAccount.id),
        eq(emailDeliveries.providerMessageId, messageId),
      ))
      .limit(1);
    if (!delivery) {
      // Provider webhooks can arrive before sendEmail has persisted the accepted
      // result. Keep the signed event retryable instead of marking it processed
      // and permanently losing delivery/bounce/complaint state.
      await db.update(providerEvents).set({
        status: "failed",
        lastError: "provider_message_pending_match",
        nextAttemptAt: new Date(Date.now() + 5 * 60_000),
      }).where(eq(providerEvents.id, inserted[0].id));
      return NextResponse.json({ error: "provider_message_pending_match" }, { status: 503 });
    }
    const bounceType = event.data?.bounce?.type ?? null;
    const hardBounce = isHardBounce({ status, bounceType });
    const softBounce = isSoftBounce({ status, bounceType });
    const effectiveStatus = softBounce ? "delivery_delayed" : status;
    const terminalFailure = hardBounce || status === "complained";
    const eventError = event.data?.bounce?.message?.slice(0, 500)
      ?? (softBounce ? "temporary_delivery_failure" : terminalFailure ? event.type : null);

    if (shouldAdvanceDeliveryStatus(delivery.status, effectiveStatus)) {
      await db.update(emailDeliveries).set({
        status: effectiveStatus,
        deliveredAt: effectiveStatus === "delivered" ? new Date() : undefined,
        error: terminalFailure || softBounce ? eventError : null,
        updatedAt: new Date(),
      }).where(and(
        eq(emailDeliveries.providerAccountId, providerAccount.id),
        eq(emailDeliveries.providerMessageId, messageId),
      ));
      await db.update(emailOutbox).set({
        status: effectiveStatus,
        error: terminalFailure || softBounce ? eventError : null,
        updatedAt: new Date(),
      }).where(and(
        eq(emailOutbox.providerAccountId, providerAccount.id),
        eq(emailOutbox.providerMessageId, messageId),
      ));
    }

    if (terminalFailure) {
      await db.insert(suppressionList).values({
        orgId: delivery.orgId,
        email: delivery.recipientNorm,
        reason: status === "complained" ? "complained" : "bounced",
      }).onConflictDoUpdate({
        target: [suppressionList.orgId, suppressionList.email],
        set: { reason: status === "complained" ? "complained" : "bounced" },
      });
      await recordSecurityEvent({
        type: "email.sending_suspended",
        orgId: delivery.orgId,
        metadata: { reason: status, provider: "resend" },
      });
      if (status === "complained") {
        await db.update(orgs).set({
          sendingStatus: "complaint_suspended",
          sendingSuspendedAt: new Date(),
          sendingSuspendedReason: "spam_complaint_review",
        }).where(eq(orgs.id, delivery.orgId));
      }
    }

    await db.update(providerEvents).set({
      status: "processed",
      processedAt: new Date(),
      lastError: null,
      nextAttemptAt: null,
    }).where(eq(providerEvents.id, inserted[0].id));
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : "processing_failed";
    await db.update(providerEvents).set({
      status: "failed",
      lastError: message,
      nextAttemptAt: new Date(Date.now() + 5 * 60_000),
    }).where(eq(providerEvents.id, inserted[0].id));
    console.error(`[resend-webhook] ${message}`);
    return NextResponse.json({ error: "processing_failed" }, { status: 500 });
  }
}
