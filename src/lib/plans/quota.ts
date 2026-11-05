/**
 * Invoice-volume quota state machine.
 *
 * The quota is deliberately soft: crossing the cap never blocks approvals or
 * sending. After the grace window the engine stops creating NEW collection
 * work for over-limit invoices; anything already in flight keeps going.
 */

export type QuotaState = "ok" | "warning" | "grace" | "exceeded";

export const QUOTA_WARNING_RATIO = 0.8;
export const QUOTA_GRACE_DAYS = 14;
const DAY = 86_400_000;

export interface QuotaSnapshot {
  state: QuotaState;
  /** usage / cap, clamped to a finite number (Infinity caps report 0). */
  usageRatio: number;
  graceEndsAt: Date | null;
  /** Whole days left in the grace window; null outside grace. */
  daysLeftInGrace: number | null;
}

export function quotaState(input: {
  usageUsd: number;
  capUsd: number;
  exceededSince?: Date | null;
  now?: Date;
}): QuotaSnapshot {
  const now = input.now ?? new Date();
  const cap = input.capUsd;

  // Unlimited tiers (Scale contracts, trial) never enter the quota machine.
  if (!Number.isFinite(cap) || cap <= 0) {
    return { state: "ok", usageRatio: 0, graceEndsAt: null, daysLeftInGrace: null };
  }

  const ratio = input.usageUsd / cap;

  if (input.usageUsd <= cap) {
    return {
      state: ratio >= QUOTA_WARNING_RATIO ? "warning" : "ok",
      usageRatio: ratio,
      graceEndsAt: null,
      daysLeftInGrace: null,
    };
  }

  // Over the cap. A missing marker means this is the first observation, so the
  // caller should persist `now` and the account starts day 0 of its grace.
  const since = input.exceededSince ?? now;
  const graceEnd = new Date(since.getTime() + QUOTA_GRACE_DAYS * DAY);
  if (now.getTime() <= graceEnd.getTime()) {
    return {
      state: "grace",
      usageRatio: ratio,
      graceEndsAt: graceEnd,
      daysLeftInGrace: Math.max(0, Math.ceil((graceEnd.getTime() - now.getTime()) / DAY)),
    };
  }
  return { state: "exceeded", usageRatio: ratio, graceEndsAt: graceEnd, daysLeftInGrace: 0 };
}

/** True when new collection work must be held for over-limit invoices. */
export function isQuotaBlockingNewWork(snapshot: QuotaSnapshot): boolean {
  return snapshot.state === "exceeded";
}
