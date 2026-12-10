import { describe, expect, it } from "vitest";
import { copilotDiagnosis, type CopilotDiagnosisFacts } from "@/lib/copilot/diagnosis";

const now = new Date("2026-12-09T10:00:00Z");
const row = {
  status: "open", amount_remaining: 15000, currency: "usd", age: 20, dispute_open: false,
  promised_date: null, action: "authenticate", decline_code: null, failure_category: null,
  attempts: null, sync_status: null, next_attempt: null, context: { paymentIntentStatus: "requires_action",
    paymentContextStatus: "complete", disputeState: "closed", declineCode: "authentication_required" },
} satisfies CopilotDiagnosisFacts;

describe("Copilot structured diagnosis", () => {
  it("shows authenticated payment action and extracts only named fields", () => {
    const result = copilotDiagnosis({ ...row, context: { ...row.context, webhookSecret: "test_secret" } }, now,
      { label: "accepted", at: now });
    expect(result).toMatchObject({ recommendedAction: "authenticate", failureCategory: "action_required",
      customerActionRequired: true, confidence: "high" });
    expect(result.evidence).toContainEqual({ field: "latest_followup", value: "accepted" });
    expect(JSON.stringify(result)).not.toContain("test_secret");
  });

  it("honors the existing dispute hold over authentication", () => {
    const result = copilotDiagnosis({ ...row, action: "hold_dispute", dispute_open: true }, now, undefined);
    expect(result).toMatchObject({ recommendedAction: "hold_dispute", customerActionRequired: false, explanation: "dispute_open" });
  });

  it("retains unknown evidence and does not surface an unconfirmed retry", () => {
    const result = copilotDiagnosis({ ...row, action: "manual_review", context: null, next_attempt: 1796810400 }, now, undefined);
    expect(result).toMatchObject({ recommendedAction: "manual_review", failureCategory: "unknown", confidence: "low" });
    expect(result.evidence.some(({ field }) => field === "scheduled_retry")).toBe(false);
  });
});
