import { describe, expect, it } from "vitest";
import { sendingBudgetLimits } from "@/lib/email/sending-budget";

describe("sendingBudgetLimits", () => {
  it("uses recipient-delivery limits by plan", () => {
    expect(sendingBudgetLimits("starter")).toEqual({
      monthly: 1_000,
      daily: 100,
      trialTotal: null,
      trialUniqueRecipients: null,
    });
    expect(sendingBudgetLimits("growth")).toEqual({
      monthly: 5_000,
      daily: 500,
      trialTotal: null,
      trialUniqueRecipients: null,
    });
    expect(sendingBudgetLimits("scale")).toEqual({
      monthly: 20_000,
      daily: 2_000,
      trialTotal: null,
      trialUniqueRecipients: null,
    });
    expect(sendingBudgetLimits("trial")).toEqual({
      monthly: 5_000,
      daily: 500,
      trialTotal: null,
      trialUniqueRecipients: null,
    });
    expect(sendingBudgetLimits("read_only")).toBeNull();
  });
});
