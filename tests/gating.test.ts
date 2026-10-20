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
    expect(resolvePlanRow({ plan: "starter", status: "active", trialEndsAt: null }, now).id).toBe("starter");
    expect(resolvePlanRow({ plan: "growth", status: "active", trialEndsAt: null }, now).id).toBe("growth");
    expect(resolvePlanRow({ plan: "scale", status: "active", trialEndsAt: null }, now).id).toBe("scale");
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
    expect(resolvePlanRow({ plan: "free", status: "active", trialEndsAt: null }, now).id).toBe("free");
  });
  it("canceled subscription falls back to read-only; past_due keeps grace", () => {
    expect(resolvePlanRow({ plan: "growth", status: "canceled", trialEndsAt: null }, now).id).toBe("read_only");
    expect(resolvePlanRow({ plan: "growth", status: "past_due", trialEndsAt: null }, now).id).toBe("growth");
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
});

describe("V1.2 tier reallocation matrix", () => {
  it("starter gains basic contact CC, delegation and notifications (volume axis differentiates tiers)", () => {
    expect(tierAllows(TIERS.starter, "basicContact")).toBe(true);
    expect(tierAllows(TIERS.starter, "gradualDelegation")).toBe(true);
    expect(tierAllows(TIERS.starter, "notifications")).toBe(true);
    expect(tierAllows(TIERS.starter, "approvals")).toBe(true);
    expect(tierAllows(TIERS.starter, "csvExport")).toBe(true);
  });
  it("starter keeps quantity-capped custom rules; growth unlocks advanced routing", () => {
    expect(tierAllows(TIERS.starter, "customRules")).toBe(true);
    expect(TIERS.starter.maxRulesPerCategory).toBe(4);
    expect(tierAllows(TIERS.starter, "advancedRouting")).toBe(false);
    expect(tierAllows(TIERS.growth, "advancedRouting")).toBe(true);
    expect(TIERS.growth.maxRulesPerCategory).toBe(Number.POSITIVE_INFINITY);
  });
  it("custom domain / slack / AI drafting are growth-tier, API is scale-tier", () => {
    expect(tierAllows(TIERS.starter, "customDomain")).toBe(false);
    expect(tierAllows(TIERS.growth, "customDomain")).toBe(true);
    expect(tierAllows(TIERS.growth, "slack")).toBe(true);
    expect(tierAllows(TIERS.growth, "aiDrafting")).toBe(true);
    expect(tierAllows(TIERS.growth, "api")).toBe(false);
    expect(tierAllows(TIERS.scale, "api")).toBe(true);
  });
  it("read-only tier blocks every actionable feature but keeps dashboards", () => {
    expect(READ_ONLY_TIER.features.dashboards).toBe(true);
    expect(READ_ONLY_TIER.features.approvals).toBe(false);
    expect(READ_ONLY_TIER.features.customRules).toBe(false);
    expect(READ_ONLY_TIER.features.notifications).toBe(false);
  });
  it("trial tier is growth-level for 14 days", () => {
    expect(TRIAL_DAYS).toBe(14);
    expect(TRIAL_TIER.features).toEqual(TIERS.growth.features);
  });
  it("rule cap covers the default 4-step sequence for starter", () => {
    expect(canAddRule(TIERS.starter, 3)).toBe(true);
    expect(canAddRule(TIERS.starter, 4)).toBe(false);
    expect(canAddRule(TIERS.growth, 99)).toBe(true);
  });
  it("free tier stays fully operable for the local review build", () => {
    expect(FREE_TIER.maxRulesPerCategory).toBe(Number.POSITIVE_INFINITY);
    expect(FREE_TIER.features.notifications).toBe(true);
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