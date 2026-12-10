import { describe, expect, it } from "vitest";
import { recipientCandidates, reminderApprovalHash } from "@/lib/dunning/reminder-approval";

describe("reminder approval facts", () => {
  const draft = { templateVersion: "2", action: "pay_invoice", amountRemaining: 325, currency: "usd" };

  it("changes the approval when payable balance, currency, CTA or template changes", () => {
    const approved = reminderApprovalHash({ draft });
    for (const change of [{ amountRemaining: 125 }, { currency: "eur" }, { action: "authenticate" }, { templateVersion: "3" }]) {
      expect(reminderApprovalHash({ draft: { ...draft, ...change } })).not.toBe(approved);
    }
  });

  it("normalizes and deduplicates recipients in the same order used by delivery", () => {
    expect(recipientCandidates("Buyer@example.com", ["buyer@example.com", "billing@example.com"], ["billing", "other@example.com"]))
      .toEqual(["buyer@example.com", "billing@example.com", "other@example.com"]);
    expect(recipientCandidates("buyer@example.com", ["billing@example.com"], ["invalid value"]))
      .toEqual(["buyer@example.com"]);
  });
});
