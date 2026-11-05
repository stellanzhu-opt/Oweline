import { describe, expect, it } from "vitest";
import { isRefundEligible } from "@/lib/billing/refund";

const base = {
  plan: "growth",
  billingCycle: "year",
  status: "active",
  firstTermRefundUsedAt: null,
};

describe("isRefundEligible", () => {
  it("allows the first annual payment", () => {
    expect(isRefundEligible(base)).toEqual({ eligible: true });
  });

  it("allows the first quarterly payment", () => {
    expect(isRefundEligible({ ...base, billingCycle: "quarter" })).toEqual({ eligible: true });
  });

  it("never allows monthly plans", () => {
    expect(isRefundEligible({ ...base, billingCycle: "month" })).toEqual({ eligible: false, reason: "not_long_term" });
  });

  it("blocks a second long-term refund", () => {
    expect(isRefundEligible({ ...base, firstTermRefundUsedAt: new Date("2026-01-01") })).toEqual({
      eligible: false,
      reason: "already_used",
    });
  });

  it("requires an active subscription", () => {
    expect(isRefundEligible({ ...base, status: "canceled" })).toEqual({ eligible: false, reason: "not_active" });
  });

  it("requires a paid plan", () => {
    expect(isRefundEligible({ ...base, plan: "trial" })).toEqual({ eligible: false, reason: "not_active" });
  });
});
