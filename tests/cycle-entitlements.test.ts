import { describe, expect, it } from "vitest";
import { resolvePlanRow, BILLING_SYNC_STALE_HOURS, PLAN_GRACE_DAYS } from "@/lib/plans/gating";

const now = new Date("2026-06-15T12:00:00.000Z");
const days = (n: number) => new Date(now.getTime() + n * 86_400_000);
const hours = (n: number) => new Date(now.getTime() + n * 3_600_000);

const baseRow = {
  plan: "growth",
  status: "active" as const,
  trialEndsAt: null,
  pastDueSince: null,
  currentPeriodEnd: null,
  cancelAtPeriodEnd: false,
  billingHold: false,
  lastSyncedAt: now,
};

describe("entitlements across quarterly and annual periods", () => {
  it("grants access for the whole quarter", () => {
    const tier = resolvePlanRow({ ...baseRow, currentPeriodEnd: days(80) }, now);
    expect(tier.id).toBe("growth");
  });

  it("grants access until the annual period ends", () => {
    const tier = resolvePlanRow({ ...baseRow, currentPeriodEnd: days(300) }, now);
    expect(tier.id).toBe("growth");
  });

  it("keeps access through the sync tolerance window", () => {
    const withinTolerance = new Date(now.getTime() - (BILLING_SYNC_STALE_HOURS - 1) * 3_600_000);
    expect(resolvePlanRow({ ...baseRow, currentPeriodEnd: withinTolerance }, now).id).toBe("growth");
  });

  it("downgrades to read-only once the period and tolerance are exceeded", () => {
    const expired = new Date(now.getTime() - (BILLING_SYNC_STALE_HOURS + 1) * 3_600_000);
    expect(resolvePlanRow({ ...baseRow, currentPeriodEnd: expired }, now).id).toBe("read_only");
  });

  it("treats a missing period end as read-only rather than unlimited", () => {
    expect(resolvePlanRow({ ...baseRow, currentPeriodEnd: null }, now).id).toBe("read_only");
  });

  it("keeps access while a cancellation is scheduled for period end", () => {
    const tier = resolvePlanRow({ ...baseRow, cancelAtPeriodEnd: true, currentPeriodEnd: days(10) }, now);
    expect(tier.id).toBe("growth");
  });

  it("revokes access after a scheduled cancellation takes effect", () => {
    const ended = new Date(now.getTime() - (BILLING_SYNC_STALE_HOURS + 1) * 3_600_000);
    const tier = resolvePlanRow({ ...baseRow, status: "canceled", cancelAtPeriodEnd: true, currentPeriodEnd: ended }, now);
    expect(tier.id).toBe("read_only");
  });

  it("allows a bounded grace period for a failed annual renewal", () => {
    const within = new Date(now.getTime() - (PLAN_GRACE_DAYS - 1) * 86_400_000);
    expect(resolvePlanRow({ ...baseRow, status: "past_due", pastDueSince: within }, now).id).toBe("growth");
  });

  it("cuts off a failed annual renewal after the grace period", () => {
    const expired = new Date(now.getTime() - (PLAN_GRACE_DAYS + 1) * 86_400_000);
    expect(resolvePlanRow({ ...baseRow, status: "past_due", pastDueSince: expired }, now).id).toBe("read_only");
  });

  it("honours a billing hold regardless of period end", () => {
    expect(resolvePlanRow({ ...baseRow, billingHold: true, currentPeriodEnd: days(30) }, now).id).toBe("read_only");
  });

  it("never resurrects an expired trial through a paid row", () => {
    // A paid plan ignores the trial window entirely; only `plan === "trial"` reads it.
    const tier = resolvePlanRow({ ...baseRow, trialEndsAt: hours(-1), currentPeriodEnd: days(30) }, now);
    expect(tier.id).toBe("growth");
  });
});
