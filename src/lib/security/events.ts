import { db } from "@/db";
import { securityEvents } from "@/db/schema";

export type SecurityEventType =
  | "login.success"
  | "login.failed"
  | "signup.created"
  | "email.verified"
  | "password.reset.requested"
  | "password.reset.completed"
  | "password.changed"
  | "account.profile_updated"
  | "mfa.enabled"
  | "mfa.disabled"
  | "mfa.failed"
  | "mfa.completed"
  | "session.revoked"
  | "account.google_linked"
  | "account.google_unlinked"
  | "stripe.connected"
  | "stripe.disconnected"
  | "stripe.byo_key_connected"
  | "stripe.byo_first_sync_failed"
  | "billing.webhook_rejected"
  | "billing.checkout_created"
  | "billing.subscription_synced"
  | "billing.subscription_changed"
  | "billing.rules_disabled_on_downgrade"
  | "billing.creem_sync_rejected"
  | "billing.admin_plan_protected"
  | "billing.subscription_change_requested"
  | "billing.subscription_change_scheduled"
  | "billing.subscription_change_canceled"
  | "billing.subscription_cancel_scheduled"
  | "billing.subscription_change_failed"
  | "billing.external_provider_change"
  | "billing.upgrade_awaiting_payment"
  | "billing.upgrade_anchor_changed"
  | "billing.refund_requested"
  | "billing.refund_partial"
  | "billing.refund_unmatched"
  | "billing.refund_applied"
  | "billing.dispute_opened"
  | "email.exported"
  | "email.sending_suspended";

export async function recordSecurityEvent(input: {
  type: SecurityEventType;
  userId?: string | null;
  orgId?: string | null;
  ipHash?: string | null;
  userAgentHash?: string | null;
  metadata?: Record<string, unknown>;
}) {
  try {
    await db.insert(securityEvents).values({
      type: input.type,
      userId: input.userId ?? null,
      orgId: input.orgId ?? null,
      ipHash: input.ipHash ?? null,
      userAgentHash: input.userAgentHash ?? null,
      metadata: input.metadata ?? {},
    });
  } catch (error) {
    console.error(`[security] failed to record ${input.type}:`, error);
  }
}
