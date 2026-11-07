import { describe, expect, it } from "vitest";
import { subscriptionCancellable } from "@/lib/billing/cancellation";

const active = {
  stripeSubscriptionId: "sub_test_123",
  billingSource: "creem",
  cancelAtPeriodEnd: false,
  status: "active",
};

describe("subscriptionCancellable", () => {
  it("offers cancellation for an active Creem subscription", () => {
    expect(subscriptionCancellable(active)).toBe(true);
  });

  it("still offers cancellation while payment is past due", () => {
    expect(subscriptionCancellable({ ...active, status: "past_due" })).toBe(true);
  });

  it("does not offer cancellation twice", () => {
    expect(subscriptionCancellable({ ...active, cancelAtPeriodEnd: true })).toBe(false);
  });

  it("does not offer cancellation for non-Creem billing sources", () => {
    expect(subscriptionCancellable({ ...active, billingSource: "contract" })).toBe(false);
    expect(subscriptionCancellable({ ...active, billingSource: "platform_admin" })).toBe(false);
  });

  it("requires an actual subscription id", () => {
    expect(subscriptionCancellable({ ...active, stripeSubscriptionId: null })).toBe(false);
    expect(subscriptionCancellable(null)).toBe(false);
    expect(subscriptionCancellable(undefined)).toBe(false);
  });

  it("does not offer cancellation for ended states", () => {
    for (const status of ["canceled", "unpaid", "incomplete", "incomplete_expired", "free"]) {
      expect(subscriptionCancellable({ ...active, status })).toBe(false);
    }
  });

  it("is independent of the self-serve change flags", async () => {
    // The decision must not read BILLING_SELF_SERVE_*: cancellation stays
    // reachable while every change flag is off.
    process.env.BILLING_SELF_SERVE_UPGRADE = "off";
    process.env.BILLING_SELF_SERVE_DOWNGRADE = "off";
    process.env.BILLING_SELF_SERVE_CYCLE_CHANGE = "off";
    expect(subscriptionCancellable(active)).toBe(true);
  });
});
