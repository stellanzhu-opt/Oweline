import { describe, expect, it } from "vitest";
import { QUOTA_GRACE_DAYS, quotaState, isQuotaBlockingNewWork } from "@/lib/plans/quota";

const now = new Date("2026-06-15T12:00:00.000Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

describe("quotaState", () => {
  it("stays ok below 80%", () => {
    expect(quotaState({ usageUsd: 31_999, capUsd: 40_000, now }).state).toBe("ok");
  });

  it("warns at exactly 80%", () => {
    expect(quotaState({ usageUsd: 32_000, capUsd: 40_000, now }).state).toBe("warning");
  });

  it("stays in warning at exactly 100%", () => {
    expect(quotaState({ usageUsd: 40_000, capUsd: 40_000, now }).state).toBe("warning");
  });

  it("starts grace on the first over-limit observation", () => {
    const snapshot = quotaState({ usageUsd: 40_001, capUsd: 40_000, exceededSince: null, now });
    expect(snapshot.state).toBe("grace");
    expect(snapshot.daysLeftInGrace).toBe(QUOTA_GRACE_DAYS);
    expect(snapshot.graceEndsAt?.getTime()).toBe(now.getTime() + QUOTA_GRACE_DAYS * 86_400_000);
  });

  it("still grants grace on the final day", () => {
    const snapshot = quotaState({ usageUsd: 60_000, capUsd: 40_000, exceededSince: daysAgo(QUOTA_GRACE_DAYS), now });
    expect(snapshot.state).toBe("grace");
    expect(snapshot.daysLeftInGrace).toBe(0);
  });

  it("blocks new work one day after grace ends", () => {
    const snapshot = quotaState({ usageUsd: 60_000, capUsd: 40_000, exceededSince: daysAgo(QUOTA_GRACE_DAYS + 1), now });
    expect(snapshot.state).toBe("exceeded");
    expect(isQuotaBlockingNewWork(snapshot)).toBe(true);
  });

  it("never blocks unlimited caps", () => {
    const snapshot = quotaState({ usageUsd: 10_000_000, capUsd: Number.POSITIVE_INFINITY, now });
    expect(snapshot.state).toBe("ok");
    expect(isQuotaBlockingNewWork(snapshot)).toBe(false);
  });

  it("never blocks a zero cap (read-only uses feature gates instead)", () => {
    expect(quotaState({ usageUsd: 5_000, capUsd: 0, now }).state).toBe("ok");
  });

  it("reports a finite usage ratio", () => {
    expect(quotaState({ usageUsd: 20_000, capUsd: 40_000, now }).usageRatio).toBe(0.5);
  });
});
