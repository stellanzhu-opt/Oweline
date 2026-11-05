import { describe, expect, it } from "vitest";
import {
  TIERS, FREE_TIER, TRIAL_TIER, READ_ONLY_TIER, TRIAL_DAYS,
  resolvePlanRow, monthlyInvoiceVolumeUsd, tierAllows, canAddRule,
} from "@/lib/plans/gating";
import { canChaseInvoice, isApprovalTimedOut } from "@/lib/dunning/engine";
import { trialDaysLeft } from "@/lib/plans/plan";

describe("resolvePlanRow", () => {
  const now = new Date("2026-10-20T00:00:00Z");
  it("maps paid plans to their tier config", () => {
    const currentPeriodEnd = new Date(now.getTime() + 5 * 86_400_000);
    expect(resolvePlanRow({ plan: "starter", status: "active", trialEndsAt: null, currentPeriodEnd }, now).id).toBe("starter");
    expect(resolvePlanRow({ plan: "growth", status: "active", trialEndsAt: null, currentPeriodEnd }, now).id).toBe("growth");
    expect(resolvePlanRow({ plan: "scale", status: "active", trialEndsAt: null, currentPeriodEnd }, now).id).toBe("scale");
  });
  it("missing row resolves to read-only (defensive default)", () => {
    expect(resolvePlanRow(undefined, now).id).toBe("read_only");
    expect(resolvePlanRow({ plan: null, status: null, trialEndsAt: null }, now).id).toBe("read_only");
  });
  it("active trial resolves to full-access trial tier", () => {
    const row = { plan: "trial", status: "active", trialEndsAt: new Date(now.getTime() + 5 * 86_400_000) };
    expect(resolvePlanRow(row, now).id).toBe("trial");
    expect(resolvePlanRow(row, now).features.approvals).toBe(true);
  });
  it("expired trial lazily downgrades to read-only", () => {
    const row = { plan: "trial", status: "active", trialEndsAt: new Date(now.getTime() - 86_400_000) };
    expect(resolvePlanRow(row, now).id).toBe("read_only");
    expect(resolvePlanRow(row, now).features.approvals).toBe(false);
  });
  it("demo account keeps full access (mock review build only)", () => {
    expect(resolvePlanRow({ plan: "free", status: "active", trialEndsAt: null }, now, { isDemo: true }).id).toBe("demo");
  });
  it("a real account with a legacy free row is read-only, never unlimited", () => {
    expect(resolvePlanRow({ plan: "free", status: "active", trialEndsAt: null }, now).id).toBe("read_only");
  });
  it("canceled subscription falls back to read-only; past_due keeps grace", () => {
    expect(resolvePlanRow({ plan: "growth", status: "canceled", trialEndsAt: null }, now).id).toBe("read_only");
    const pastDueSince = new Date(now.getTime() - 86_400_000);
    expect(resolvePlanRow({ plan: "growth", status: "past_due", trialEndsAt: null, pastDueSince }, now).id).toBe("growth");
    expect(resolvePlanRow({ plan: "growth", status: "past_due", trialEndsAt: null, pastDueSince: new Date(now.getTime() - 8 * 86_400_000) }, now).id).toBe("read_only");
  });
  it("trialing subscriptions require a current, recently synced period", () => {
    expect(resolvePlanRow({ plan: "growth", status: "trialing", trialEndsAt: null }, now).id).toBe("read_only");
    expect(resolvePlanRow({
      plan: "growth",
      status: "trialing",
      trialEndsAt: null,
      currentPeriodEnd: new Date(now.getTime() + 86_400_000),
    }, now).id).toBe("growth");
    expect(resolvePlanRow({
      plan: "growth",
      status: "trialing",
      trialEndsAt: null,
      currentPeriodEnd: new Date(now.getTime() - 3 * 86_400_000),
    }, now).id).toBe("read_only");
  });
});

describe("monthlyInvoiceVolumeUsd", () => {
  const now = new Date("2026-10-20T00:00:00Z");
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);
  it("averages the last 90 days of invoiced volume (sum / 3 months)", () => {
    const invs = [
      { amountDue: 600_000, createdAtStripe: daysAgo(10) },  // $6000
      { amountDue: 300_000, createdAtStripe: daysAgo(40) },  // $3000
      { amountDue: 300_000, createdAtStripe: daysAgo(80) },  // $3000
      { amountDue: 900_000, createdAtStripe: daysAgo(120) }, // outside window
    ];
    expect(monthlyInvoiceVolumeUsd(invs, now)).toBe(4000);
  });
  it("ignores invoices older than 90 days", () => {
    expect(monthlyInvoiceVolumeUsd([{ amountDue: 500_000, createdAtStripe: daysAgo(91) }], now)).toBe(0);
  });
  it("fails closed when recent volume contains an unsupported currency", () => {
    expect(monthlyInvoiceVolumeUsd([
      { amountDue: 100_000, currency: "usd", createdAtStripe: daysAgo(10) },
      { amountDue: 100_000, currency: "eur", createdAtStripe: daysAgo(20) },
    ], now)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("V1.8 value-based tier matrix", () => {
  it("gives every paid tier the complete workflow", () => {
    for (const tier of [TIERS.starter, TIERS.growth, TIERS.scale]) {
      expect(tierAllows(tier, "approvals")).toBe(true);
      expect(tierAllows(tier, "gradualDelegation")).toBe(true);
      expect(tierAllows(tier, "notifications")).toBe(true);
      expect(tierAllows(tier, "csvExport")).toBe(true);
      expect(tierAllows(tier, "dataImport")).toBe(true);
      expect(tierAllows(tier, "customRules")).toBe(true);
    }
  });
  it("uses rule count only as an anti-abuse guardrail", () => {
    expect(TIERS.starter.maxRulesPerCategory).toBe(8);
    expect(TIERS.growth.maxRulesPerCategory).toBe(8);
    expect(TIERS.scale.maxRulesPerCategory).toBe(8);
  });
  it("differentiates Growth with capabilities Starter cannot use", () => {
    expect(TIERS.starter.ruleConditions).toBe(false);
    expect(TIERS.growth.ruleConditions).toBe(true);
    expect(TIERS.starter.slackNotifications).toBe(false);
    expect(TIERS.growth.slackNotifications).toBe(true);
    expect(TIERS.starter.reportExport).toBe(false);
    expect(TIERS.growth.reportExport).toBe(true);
    expect(TIERS.starter.maxStripeConnections).toBe(1);
    expect(TIERS.growth.maxStripeConnections).toBe(3);
    expect(TIERS.scale.maxStripeConnections).toBe(10);
  });
  it("scales recipient ceilings with the tier", () => {
    expect(TIERS.starter.maxRecipientsPerEmail).toBe(3);
    expect(TIERS.growth.maxRecipientsPerEmail).toBe(10);
    expect(TIERS.scale.maxRecipientsPerEmail).toBe(20);
  });
  it("read-only tier blocks every actionable feature but keeps dashboards", () => {
    expect(READ_ONLY_TIER.features.dashboards).toBe(true);
    expect(READ_ONLY_TIER.features.approvals).toBe(false);
    expect(READ_ONLY_TIER.features.customRules).toBe(false);
    expect(READ_ONLY_TIER.features.notifications).toBe(false);
    expect(READ_ONLY_TIER.ruleConditions).toBe(false);
  });
  it("trial tier is growth-level for 14 days", () => {
    expect(TRIAL_DAYS).toBe(14);
    expect(TRIAL_TIER.features).toEqual(TIERS.growth.features);
  });
  it("rule cap is an identical eight-step guardrail on every paid tier", () => {
    expect(canAddRule(TIERS.starter, 7)).toBe(true);
    expect(canAddRule(TIERS.starter, 8)).toBe(false);
    expect(canAddRule(TIERS.growth, 7)).toBe(true);
    expect(canAddRule(TIERS.growth, 8)).toBe(false);
  });
  it("demo tier stays fully operable for the local review build", () => {
    expect(FREE_TIER.maxRulesPerCategory).toBe(8);
    expect(FREE_TIER.features.notifications).toBe(true);
    expect(FREE_TIER.id).toBe("demo");
  });
});

describe("backfill and approval-timeout helpers", () => {
  it("imported invoices are not chased until confirmed", () => {
    expect(canChaseInvoice(null)).toBe(true);
    expect(canChaseInvoice("confirmed")).toBe(true);
    expect(canChaseInvoice("imported")).toBe(false);
  });
  it("awaiting approvals older than 7 days time out", () => {
    const now = new Date("2026-10-20T00:00:00Z");
    expect(isApprovalTimedOut(new Date(now.getTime() - 6 * 86_400_000), now)).toBe(false);
    expect(isApprovalTimedOut(new Date(now.getTime() - 8 * 86_400_000), now)).toBe(true);
  });
});

describe("trialDaysLeft", () => {
  it("counts remaining days and reports negative when expired", () => {
    const now = new Date("2026-10-20T00:00:00Z");
    expect(trialDaysLeft(new Date(now.getTime() + 5.5 * 86_400_000), now)).toBe(6);
    expect(trialDaysLeft(new Date(now.getTime() - 2 * 86_400_000), now)).toBe(-2);
    expect(trialDaysLeft(null, now)).toBeNull();
  });
});


