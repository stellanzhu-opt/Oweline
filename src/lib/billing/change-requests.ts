import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { billingChangeRequests } from "@/db/schema";

/**
 * The change-request state machine.
 *
 * Every subscription change the customer asks for becomes a row here first.
 * The row is the only thing that may later change entitlements, and it may
 * only move forward through the states below.
 */

export type ChangeStatus =
  | "draft"
  | "confirmed"
  | "awaiting_payment"
  | "scheduled"
  | "provider_prepared"
  | "awaiting_recheckout"
  | "applying"
  | "applied"
  | "canceled"
  | "failed"
  | "unknown"
  | "needs_support";

/** States in which a request still occupies the account. */
export const OPEN_REQUEST_STATUSES: ChangeStatus[] = [
  "draft",
  "confirmed",
  "awaiting_payment",
  "scheduled",
  "provider_prepared",
  "awaiting_recheckout",
  "applying",
];

/** States that are finished and no longer block a new request. */
export const TERMINAL_REQUEST_STATUSES: ChangeStatus[] = [
  "applied",
  "canceled",
  "failed",
  "unknown",
  "needs_support",
];

const ALLOWED_TRANSITIONS: Record<ChangeStatus, ChangeStatus[]> = {
  draft: ["confirmed", "canceled"],
  confirmed: ["awaiting_payment", "scheduled", "applied", "canceled", "failed", "unknown", "needs_support"],
  awaiting_payment: ["applied", "failed", "unknown", "needs_support", "canceled"],
  scheduled: ["provider_prepared", "awaiting_recheckout", "applied", "canceled", "failed", "needs_support"],
  provider_prepared: ["awaiting_recheckout", "applied", "canceled", "failed", "needs_support"],
  awaiting_recheckout: ["applied", "failed", "needs_support", "canceled"],
  applying: ["applied", "failed", "unknown", "needs_support"],
  applied: [],
  canceled: [],
  failed: [],
  unknown: ["needs_support", "applied", "failed", "canceled"],
  needs_support: ["applied", "failed", "canceled"],
};

export function canTransition(from: ChangeStatus, to: ChangeStatus): boolean {
  return (ALLOWED_TRANSITIONS[from] ?? []).includes(to);
}

export interface ChangeRequestRow {
  id: string;
  userId: string;
  kind: string;
  fromTier: string | null;
  fromCycle: string | null;
  toTier: string | null;
  toCycle: string | null;
  fromProductId: string | null;
  toProductId: string | null;
  status: string;
  effectiveAt: Date | null;
  estimatedCreditCents: number | null;
  estimatedChargeCents: number | null;
  estimatedTaxCents: number | null;
  estimatedTotalCents: number | null;
  quoteKind: string;
  snapshotVersion: number;
  subscriptionId: string | null;
  attemptId: string | null;
  idempotencyKey: string | null;
  lastError: string | null;
  supersedesId: string | null;
  createdAt: Date;
  updatedAt: Date;
  confirmedAt: Date | null;
  appliedAt: Date | null;
}

export async function listChangeRequests(
  userId: string,
  limit = 20,
): Promise<ChangeRequestRow[]> {
  return db
    .select()
    .from(billingChangeRequests)
    .where(eq(billingChangeRequests.userId, userId))
    .orderBy(desc(billingChangeRequests.createdAt))
    .limit(limit);
}

export async function getOpenChangeRequest(userId: string, executor: import("@/db/executor").DbExecutor = db): Promise<ChangeRequestRow | null> {
  const rows = await executor
    .select()
    .from(billingChangeRequests)
    .where(
      and(
        eq(billingChangeRequests.userId, userId),
        inArray(billingChangeRequests.status, OPEN_REQUEST_STATUSES as [string, ...string[]]),
      ),
    )
    .orderBy(desc(billingChangeRequests.createdAt))
    .limit(1);
  return rows[0] ?? null;
}

export async function findChangeRequestByIdempotencyKey(
  idempotencyKey: string,
): Promise<ChangeRequestRow | null> {
  const rows = await db
    .select()
    .from(billingChangeRequests)
    .where(eq(billingChangeRequests.idempotencyKey, idempotencyKey))
    .limit(1);
  return rows[0] ?? null;
}

export async function getChangeRequest(id: string, executor: import("@/db/executor").DbExecutor = db): Promise<ChangeRequestRow | null> {
  const rows = await executor.select().from(billingChangeRequests).where(eq(billingChangeRequests.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function createChangeRequest(input: {
  userId: string;
  kind: string;
  fromTier: string | null;
  fromCycle: string | null;
  toTier: string | null;
  toCycle: string | null;
  fromProductId: string | null;
  toProductId: string | null;
  status: string;
  effectiveAt: Date | null;
  estimatedCreditCents?: number | null;
  estimatedChargeCents?: number | null;
  estimatedTaxCents?: number | null;
  estimatedTotalCents?: number | null;
  quoteKind?: string;
  snapshotVersion: number;
  subscriptionId?: string | null;
  idempotencyKey?: string | null;
  supersedesId?: string | null;
}): Promise<ChangeRequestRow> {
  const [row] = await db
    .insert(billingChangeRequests)
    .values({
      userId: input.userId,
      kind: input.kind,
      fromTier: input.fromTier,
      fromCycle: input.fromCycle,
      toTier: input.toTier,
      toCycle: input.toCycle,
      fromProductId: input.fromProductId,
      toProductId: input.toProductId,
      status: input.status,
      effectiveAt: input.effectiveAt,
      estimatedCreditCents: input.estimatedCreditCents ?? null,
      estimatedChargeCents: input.estimatedChargeCents ?? null,
      estimatedTaxCents: input.estimatedTaxCents ?? null,
      estimatedTotalCents: input.estimatedTotalCents ?? null,
      quoteKind: input.quoteKind ?? "estimate",
      snapshotVersion: input.snapshotVersion,
      subscriptionId: input.subscriptionId ?? null,
      idempotencyKey: input.idempotencyKey ?? null,
      supersedesId: input.supersedesId ?? null,
      updatedAt: new Date(),
    })
    .returning();
  return row;
}

/**
 * Moves a request forward. Illegal transitions are refused so a late
 * webhook can never reopen a finished request.
 */
export async function transitionChangeRequest(
  id: string,
  to: ChangeStatus,
  patch: Partial<{
    effectiveAt: Date | null;
    estimatedCreditCents: number | null;
    estimatedChargeCents: number | null;
    estimatedTaxCents: number | null;
    estimatedTotalCents: number | null;
    quoteKind: string;
    attemptId: string | null;
    lastError: string | null;
    appliedAt: Date | null;
    confirmedAt: Date | null;
  }> = {},
  executor: import("@/db/executor").DbExecutor = db,
): Promise<{ ok: boolean; detail: string }> {
  const row = await getChangeRequest(id, executor);
  if (!row) return { ok: false, detail: "unknown_request" };
  if (row.status === to) return { ok: true, detail: "unchanged" };
  if (!canTransition(row.status as ChangeStatus, to)) {
    return { ok: false, detail: `illegal_transition:${row.status}->${to}` };
  }
  const changed = await executor
    .update(billingChangeRequests)
    .set({ status: to, updatedAt: new Date(), ...patch })
    .where(and(eq(billingChangeRequests.id, id), eq(billingChangeRequests.status, row.status)))
    .returning({ id: billingChangeRequests.id });
  if (!changed.length) return { ok: false, detail: "concurrent_transition" };
  return { ok: true, detail: to };
}

/** The request that is waiting to take effect at the end of a period. */
export async function findScheduledRequest(
  userId: string,
): Promise<ChangeRequestRow | null> {
  const rows = await db
    .select()
    .from(billingChangeRequests)
    .where(
      and(
        eq(billingChangeRequests.userId, userId),
        inArray(billingChangeRequests.status, ["scheduled", "provider_prepared", "awaiting_recheckout"] as [string, ...string[]]),
      ),
    )
    .orderBy(desc(billingChangeRequests.createdAt))
    .limit(1);
  return rows[0] ?? null;
}

/** Closes every request that is still open for an account. */
export async function cancelOpenRequests(
  userId: string,
  reason: string,
): Promise<number> {
  const rows = await db
    .select({ id: billingChangeRequests.id })
    .from(billingChangeRequests)
    .where(
      and(
        eq(billingChangeRequests.userId, userId),
        inArray(billingChangeRequests.status, OPEN_REQUEST_STATUSES as [string, ...string[]]),
      ),
    );
  for (const row of rows) {
    await db
      .update(billingChangeRequests)
      .set({ status: "canceled", lastError: reason, updatedAt: new Date() })
      .where(eq(billingChangeRequests.id, row.id));
  }
  return rows.length;
}

export { sql };
