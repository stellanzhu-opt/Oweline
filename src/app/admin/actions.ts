"use server";

import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  emailDeliveries,
  emailDeliveryAttempts,
  emailOutbox,
  dunningEvents,
  orgs,
  securityEvents,
} from "@/db/schema";
import { requireAdminStepUp } from "@/lib/security/authz";
import { aggregateDeliveryStatus } from "@/lib/dunning/business-safety";
import { grantAdminPlan, revokeAdminPlanGrants } from "@/lib/billing/admin-grants";
import { users } from "@/db/schema";

export async function resolveUnknownDeliveryAction(formData: FormData) {
  const current = await requireAdminStepUp();
  const outboxId = String(formData.get("outboxId") ?? "");
  const resolution = String(formData.get("resolution") ?? "");
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 500);
  if (!outboxId || !reason || !["accepted", "failed"].includes(resolution)) return;
  const [row] = await db.select().from(emailOutbox).where(and(
    eq(emailOutbox.id, outboxId),
    eq(emailOutbox.status, "unknown"),
  )).limit(1);
  if (!row) return;
  await db.transaction(async (tx) => {
    const [updated] = await tx.update(emailOutbox).set({
      status: resolution === "accepted" ? "sent" : "failed",
      error: resolution === "accepted" ? null : "operator_marked_retryable",
      updatedAt: new Date(),
    }).where(and(eq(emailOutbox.id, row.id), eq(emailOutbox.status, "unknown"))).returning({ id: emailOutbox.id });
    if (!updated) return;
    await tx.update(emailDeliveryAttempts).set({
      state: resolution === "accepted" ? "accepted" : "definitely_rejected",
      errorCode: resolution === "accepted" ? null : "operator_marked_retryable",
      retryAt: resolution === "accepted" ? null : new Date(),
      completedAt: new Date(),
      leaseExpiresAt: null,
    }).where(and(
      eq(emailDeliveryAttempts.outboxId, row.id),
      eq(emailDeliveryAttempts.state, "unknown"),
    ));
    const relatedDeliveries = await tx.select({
      eventId: emailDeliveries.eventId,
    }).from(emailDeliveries).where(eq(emailDeliveries.outboxId, row.id));
    await tx.update(emailDeliveries).set({
      status: resolution === "accepted" ? "sent" : "failed",
      attemptState: resolution === "accepted" ? "accepted" : "definitely_rejected",
      error: resolution === "accepted" ? null : "operator_marked_retryable",
      updatedAt: new Date(),
    }).where(eq(emailDeliveries.outboxId, row.id));
    for (const delivery of relatedDeliveries) {
      const siblings = await tx.select({ status: emailDeliveries.status }).from(emailDeliveries).where(eq(emailDeliveries.eventId, delivery.eventId));
      const status = aggregateDeliveryStatus(siblings.map((item) => item.status));
      await tx.update(dunningEvents).set({ status, sentAt: status === "sent" ? new Date() : null, lockedUntil: null, cancelReason: null }).where(eq(dunningEvents.id, delivery.eventId));
    }
    await tx.insert(securityEvents).values({
      userId: current.user.id,
      orgId: row.orgId,
      type: "email_unknown_resolved",
      metadata: { outboxId: row.id, resolution, reason },
    });
  });
  revalidatePath("/admin");
}

export async function releaseSendingSuspensionAction(formData: FormData) {
  const current = await requireAdminStepUp();
  const orgId = String(formData.get("orgId") ?? "");
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 500);
  if (!orgId || !reason) return;
  await db.transaction(async (tx) => {
    await tx.update(orgs).set({
      sendingStatus: "active",
      sendingSuspendedAt: null,
      sendingSuspendedReason: null,
    }).where(and(
      eq(orgs.id, orgId),
      sql`${orgs.sendingStatus} in ('complaint_suspended','provider_suspended','identity_locked')`,
    ));
    await tx.insert(securityEvents).values({
      userId: current.user.id,
      orgId,
      type: "email_sending_suspension_released",
      metadata: { reason },
    });
  });
  revalidatePath("/admin");
}

async function targetNonAdminUser(userId: string) {
  const [row] = await db
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!row || row.role === "admin") return null;
  return row;
}

export async function setUserPlanGrantAction(formData: FormData) {
  const current = await requireAdminStepUp();
  const userId = String(formData.get("userId") ?? "");
  const tier = String(formData.get("tier") ?? "");
  const startsAtRaw = String(formData.get("startsAt") ?? "");
  const endsAtRaw = String(formData.get("endsAt") ?? "");
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 500);
  if (!userId || !["starter", "growth"].includes(tier) || !startsAtRaw || !endsAtRaw) return;
  const target = await targetNonAdminUser(userId);
  if (!target) return;
  const startsAt = new Date(startsAtRaw.length === 10 ? startsAtRaw + "T00:00:00.000Z" : startsAtRaw);
  const endsAt = new Date(endsAtRaw.length === 10 ? endsAtRaw + "T23:59:59.999Z" : endsAtRaw);
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || startsAt.getTime() >= endsAt.getTime()) return;
  await grantAdminPlan({
    userId: target.id,
    tier: tier as "starter" | "growth",
    startsAt,
    endsAt,
    reason: reason || null,
    createdBy: current.user.id,
  });
  await db.insert(securityEvents).values({
    userId: current.user.id,
    orgId: null,
    type: "admin_plan_grant_set",
    metadata: {
      targetUserId: target.id,
      tier,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      reason: reason || null,
    },
  });
  revalidatePath("/admin");
}

export async function revokeUserPlanGrantAction(formData: FormData) {
  const current = await requireAdminStepUp();
  const userId = String(formData.get("userId") ?? "");
  if (!userId) return;
  const target = await targetNonAdminUser(userId);
  if (!target) return;
  const revoked = await revokeAdminPlanGrants(target.id);
  if (revoked === 0) return;
  await db.insert(securityEvents).values({
    userId: current.user.id,
    orgId: null,
    type: "admin_plan_grant_revoked",
    metadata: { targetUserId: target.id, revokedAt: new Date().toISOString() },
  });
  revalidatePath("/admin");
}
