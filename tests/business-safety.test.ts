import { describe, expect, it } from "vitest";
import { invoiceDueDate, selectedApprovalIds, aggregateDeliveryStatus, stripeCollectionHold } from "@/lib/dunning/business-safety";

describe("business boundary decisions", () => {
  it("anchors invoices without a due date to finalization, then creation", () => {
    expect(invoiceDueDate({ created: 100, due_date: null, status_transitions: { finalized_at: 200 } }).getTime()).toBe(200000);
    expect(invoiceDueDate({ created: 100, due_date: null }).getTime()).toBe(100000);
  });
  it("only selects explicit UUIDs with a bounded batch", () => {
    const id = "00000000-0000-4000-8000-000000000001";
    expect(selectedApprovalIds([id, id, "invalid"])).toEqual([id]);
    expect(selectedApprovalIds([])).toEqual([]);
  });
  it("does not mark a multi-recipient event sent while another delivery remains uncertain", () => {
    expect(aggregateDeliveryStatus(["sent", "unknown"])).toBe("partially_sent");
    expect(aggregateDeliveryStatus(["sent", "sent"])).toBe("sent");
    expect(aggregateDeliveryStatus(["failed", "unknown"])).toBe("failed");
  });
  it("holds missing primary recipients and unconfirmed Stripe dispute or payment context", () => {
    expect(stripeCollectionHold("", null)).toBe("customer_email_missing");
    expect(stripeCollectionHold("buyer@example.com", { disputeState: "unknown" })).toBe("stripe_context_unavailable");
    expect(stripeCollectionHold("buyer@example.com", { paymentContextStatus: "permission_limited" })).toBe("stripe_context_unavailable");
    expect(stripeCollectionHold("buyer@example.com", null)).toBeNull();
  });
});
