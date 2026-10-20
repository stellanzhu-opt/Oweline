import { describe, expect, it } from "vitest";
import { TIERS, FREE_TIER, tierForPlan, monthlyInvoiceVolumeUsd, tierAllows, canAddRule } from "@/lib/plans/gating";

describe("tierForPlan", () => {
  it("maps paid plans to their tier config", () => {
    expect(tierForPlan("starter").id).toBe("starter");
    expect(tierForPlan("growth").id).toBe("growth");
    expect(tierForPlan("scale").id).toBe("scale");
  });
  it("falls back to free tier for unknown/missing plans", () => {
    expect(tierForPlan("free").id).toBe("free");
    expect(tierForPlan(null).id).toBe("free");
    expect(tierForPlan("bogus").id).toBe("free");
  });
  it("free tier keeps the local review build fully operable", () => {
    expect(FREE_TIER.maxRulesPerCategory).toBe(Number.POSITIVE_INFINITY);
    expect(FREE_TIER.features.notifications).toBe(true);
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

describe("feature gating", () => {
  it("starter lacks growth-tier features", () => {
    expect(tierAllows(TIERS.starter, "customDomain")).toBe(false);
    expect(tierAllows(TIERS.starter, "notifications")).toBe(false);
    expect(tierAllows(TIERS.starter, "approvals")).toBe(true);
  });
  it("scale unlocks api", () => {
    expect(tierAllows(TIERS.growth, "api")).toBe(false);
    expect(tierAllows(TIERS.scale, "api")).toBe(true);
  });
  it("rule cap covers the default 4-step sequence for starter", () => {
    expect(canAddRule(TIERS.starter, 3)).toBe(true);
    expect(canAddRule(TIERS.starter, 4)).toBe(false);
    expect(canAddRule(TIERS.growth, 99)).toBe(true);
  });
});
