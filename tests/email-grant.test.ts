import { describe, expect, it } from "vitest";
import { sendingGrantDecision } from "@/lib/email/sending-budget";
import { proratedMonthlyIncrement } from "@/lib/billing/proration";

const GROWTH = { monthly: 5000, daily: 500 };
const STARTER = { monthly: 1000, daily: 100 };

describe("sending allowance grants", () => {
  it("starts a window at the tier limit", () => {
    const decision = sendingGrantDecision({
      kind: "tier_start",
      currentMonthly: 0,
      currentDaily: 0,
      tierLimits: GROWTH,
      fromTierMonthlyLimit: null,
      now: new Date("2026-11-01T00:00:00Z"),
    });
    expect(decision.monthly).toBe(5000);
    expect(decision.daily).toBe(500);
  });

  it("keeps the trial room when the trial converts to a paid plan", () => {
    const decision = sendingGrantDecision({
      kind: "trial",
      currentMonthly: 5000,
      currentDaily: 500,
      tierLimits: STARTER,
      fromTierMonthlyLimit: null,
      now: new Date("2026-11-10T00:00:00Z"),
    });
    expect(decision.monthly).toBe(5000);
    expect(decision.daily).toBe(100);
    expect(decision.granted).toBe(0);
  });

  it("gives a paid upgrade only the time left in the month", () => {
    const now = new Date("2026-11-16T00:00:00Z");
    const decision = sendingGrantDecision({
      kind: "upgrade_prorated",
      currentMonthly: 1000,
      currentDaily: 100,
      tierLimits: GROWTH,
      fromTierMonthlyLimit: 1000,
      now,
    });
    expect(decision.granted).toBe(proratedMonthlyIncrement(1000, 5000, now));
    expect(decision.monthly).toBe(1000 + decision.granted);
    expect(decision.granted).toBeLessThan(4000);
    expect(decision.daily).toBe(500);
  });

  it("gives one day of extra allowance when the upgrade happens on the last day", () => {
    const decision = sendingGrantDecision({
      kind: "upgrade_prorated",
      currentMonthly: 1000,
      currentDaily: 100,
      tierLimits: GROWTH,
      fromTierMonthlyLimit: 1000,
      now: new Date("2026-11-30T12:00:00Z"),
    });
    expect(decision.granted).toBe(133);
    expect(decision.monthly).toBe(1133);
  });

  it("drops the allowance to the lower tier on a downgrade", () => {
    const decision = sendingGrantDecision({
      kind: "tier_start",
      currentMonthly: 5000,
      currentDaily: 500,
      tierLimits: STARTER,
      fromTierMonthlyLimit: null,
      now: new Date("2026-11-16T00:00:00Z"),
    });
    expect(decision.monthly).toBe(1000);
    expect(decision.daily).toBe(100);
  });

  it("never lowers the allowance through a manual grant", () => {
    const decision = sendingGrantDecision({
      kind: "manual",
      currentMonthly: 5000,
      currentDaily: 500,
      tierLimits: STARTER,
      fromTierMonthlyLimit: null,
      now: new Date("2026-11-16T00:00:00Z"),
    });
    expect(decision.monthly).toBe(5000);
  });
});
