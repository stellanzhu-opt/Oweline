import { db } from "@/db";
import type { DbExecutor } from "@/db/executor";
import { receivablesProductEvents } from "@/db/schema";

type Milestone = "signup_completed" | "stripe_connected" | "initial_sync_completed"
  | "health_check_completed" | "actionable_case_found" | "followup_approved"
  | "trial_started" | "subscription_started" | "subscription_cancelled"
  | "followup_sent" | "followup_delivered";
type Visit = "action_queue_opened" | "case_viewed" | "recovery_link_opened" | "recommendation_viewed";

export type PublicExperienceEvent = "demo_viewed" | "hero_demo_clicked" | "hero_signup_clicked" | "product_demo_scenario_changed";

type ReceivablesEventInput =
  | { event: Milestone | Visit; orgId: string; dedupeKey?: string }
  | { event: PublicExperienceEvent; orgId: null; dedupeKey?: string };

export async function insertReceivablesEvent(executor: DbExecutor, input: ReceivablesEventInput, occurredAt?: Date) {
    await executor.insert(receivablesProductEvents).values({
      event: input.event,
      orgId: input.orgId,
      dedupeKey: input.dedupeKey ? `${input.orgId ?? "demo"}:${input.event}:${input.dedupeKey}` : null,
      createdAt: occurredAt,
    }).onConflictDoNothing();
}

export async function recordReceivablesEvent(input: ReceivablesEventInput) {
  try {
    await insertReceivablesEvent(db, input);
  } catch {
    console.warn("[receivables] product event write failed", input.event);
  }
}
