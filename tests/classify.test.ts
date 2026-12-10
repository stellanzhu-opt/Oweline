import { describe, it, expect } from "vitest";
import { classifyDecline } from "@/lib/stripe/classify";

describe("classifyDecline", () => {
  it("maps soft/retryable codes to soft", () => {
    expect(classifyDecline("insufficient_funds")).toBe("soft");
    expect(classifyDecline("generic_decline")).toBe("soft");
    expect(classifyDecline("try_again_later")).toBe("soft");
    expect(classifyDecline("do_not_honor")).toBe("soft");
  });

  it("maps expired_card to expired", () => {
    expect(classifyDecline("expired_card")).toBe("expired");
  });

  it("maps hard/cannot-retry codes to hard", () => {
    expect(classifyDecline("card_lost")).toBe("hard");
    expect(classifyDecline("stolen_card")).toBe("hard");
    expect(classifyDecline("fraudulent")).toBe("hard");
    expect(classifyDecline("do_not_try_again")).toBe("hard");
  });

  it("falls back to invoice_unpaid when no decline code (no card charge)", () => {
    expect(classifyDecline(null)).toBe("invoice_unpaid");
    expect(classifyDecline("")).toBe("invoice_unpaid");
  });

  it("keeps unknown codes distinct from retryable failures", () => {
    expect(classifyDecline("some_future_code")).toBe("unknown");
    expect(classifyDecline("lost_card")).toBe("hard");
  });

  it("is case-insensitive", () => {
    expect(classifyDecline("Expired_Card")).toBe("expired");
  });
});
