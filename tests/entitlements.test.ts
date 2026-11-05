import { describe, expect, it } from "vitest";
import { evaluateAccess, type UsageSnapshot } from "@/lib/plans/entitlements";
import { DEMO_TIER, READ_ONLY_TIER, TIERS, TRIAL_TIER } from "@/lib/plans/gating";

const usage = (monthlyInvoiceVolumeUsd = 0, invoiceCapUsd = 40_000): UsageSnapshot => ({
  monthlyInvoiceVolumeUsd,
  invoiceCapUsd,
});

describe("evaluateAccess", () => {
  it("blocks every write action in read-only state", () => {
    expect(evaluateAccess(READ_ONLY_TIER, "approve", usage())).toMatchObject({
      allowed: false,
      reason: "read_only",
    });
  });

  it("keeps data export available in read-only state", () => {
    expect(evaluateAccess(READ_ONLY_TIER, "export", usage())).toMatchObject({ allowed: true });
    for (const action of ["approve", "autoApprove", "notify", "runDunning", "import", "manageRules"] as const) {
      expect(evaluateAccess(READ_ONLY_TIER, action, usage())).toMatchObject({
        allowed: false,
        reason: "read_only",
      });
    }
  });

  it("keeps the full workflow available on every paid tier", () => {
    for (const tier of [TIERS.starter, TIERS.growth, TIERS.scale]) {
      for (const action of ["approve", "autoApprove", "export", "notify", "runDunning", "import", "manageRules"] as const) {
        expect(evaluateAccess(tier, action, usage())).toMatchObject({ allowed: true });
      }
    }
  });

  it("never blocks approvals or sending because of the volume cap", () => {
    expect(evaluateAccess(TIERS.starter, "approve", usage(200_000), { quota: "exceeded" })).toMatchObject({ allowed: true });
    expect(evaluateAccess(TIERS.starter, "runDunning", usage(200_000), { quota: "exceeded" })).toMatchObject({ allowed: true });
    expect(evaluateAccess(TIERS.starter, "autoApprove", usage(200_000), { quota: "exceeded" })).toMatchObject({ allowed: true });
    expect(evaluateAccess(TIERS.starter, "export", usage(200_000), { quota: "exceeded" })).toMatchObject({ allowed: true });
  });

  it("blocks only new rules and imports once the grace window is over", () => {
    expect(evaluateAccess(TIERS.starter, "createRule", usage(200_000), { quota: "exceeded" })).toMatchObject({
      allowed: false,
      reason: "quota_exceeded",
    });
    expect(evaluateAccess(TIERS.starter, "import", usage(200_000), { quota: "exceeded" })).toMatchObject({
      allowed: false,
      reason: "quota_exceeded",
    });
    expect(evaluateAccess(TIERS.starter, "createRule", usage(200_000), { quota: "grace" })).toMatchObject({ allowed: true });
  });

  it("denies adding a rule when the category already reaches its cap", () => {
    expect(evaluateAccess(TIERS.starter, "createRule", usage(), { currentRulesInCategory: 7 })).toMatchObject({ allowed: true });
    expect(evaluateAccess(TIERS.starter, "createRule", usage(), { currentRulesInCategory: 8 })).toMatchObject({
      allowed: false,
      reason: "rule_limit",
    });
  });

  it("uses the same rule guardrail on every paid tier", () => {
    for (const tier of [TIERS.starter, TIERS.growth, TIERS.scale]) {
      expect(tier.maxRulesPerCategory).toBe(8);
      expect(evaluateAccess(tier, "createRule", usage(), { currentRulesInCategory: 8 })).toMatchObject({
        allowed: false,
        reason: "rule_limit",
      });
    }
  });

  it("gives the trial the same usage gates as Growth", () => {
    expect(evaluateAccess(TRIAL_TIER, "autoApprove", usage(1_000_000, Infinity))).toMatchObject({ allowed: true });
    expect(TRIAL_TIER.invoiceCapUsd).toBe(TIERS.growth.invoiceCapUsd);
    expect(TRIAL_TIER.ruleConditions).toBe(true);
  });

  it("keeps the demo review account fully writable", () => {
    expect(evaluateAccess(DEMO_TIER, "import", usage(1_000_000, Infinity))).toMatchObject({ allowed: true });
  });
});
