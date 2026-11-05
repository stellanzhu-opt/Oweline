import { describe, expect, it } from "vitest";
import {
  isHardBounce,
  isSoftBounce,
  shouldAdvanceDeliveryStatus,
} from "@/lib/email/webhook-state";

describe("Resend webhook delivery state machine", () => {
  it("does not let a late sent event overwrite delivered", () => {
    expect(shouldAdvanceDeliveryStatus("delivered", "sent")).toBe(false);
    expect(shouldAdvanceDeliveryStatus("sent", "delivered")).toBe(true);
  });

  it("does not let delivered and bounced overwrite each other", () => {
    expect(shouldAdvanceDeliveryStatus("delivered", "bounced")).toBe(false);
    expect(shouldAdvanceDeliveryStatus("bounced", "delivered")).toBe(false);
  });

  it("keeps complaint as the highest terminal state", () => {
    expect(shouldAdvanceDeliveryStatus("delivered", "complained")).toBe(true);
    expect(shouldAdvanceDeliveryStatus("complained", "delivered")).toBe(false);
    expect(shouldAdvanceDeliveryStatus("complained", "complained")).toBe(false);
  });

  it("classifies hard and soft bounces without treating every bounce as permanent", () => {
    expect(isHardBounce({ status: "bounced", bounceType: "Permanent" })).toBe(true);
    expect(isSoftBounce({ status: "bounced", bounceType: "Transient" })).toBe(true);
    expect(isHardBounce({ status: "bounced", bounceType: "Temporary" })).toBe(false);
    expect(isSoftBounce({ status: "bounced", bounceType: "Permanent" })).toBe(false);
  });

  it("does not advance an equal-rank terminal event", () => {
    expect(shouldAdvanceDeliveryStatus("delivered", "delivered")).toBe(false);
    expect(shouldAdvanceDeliveryStatus("failed", "unknown")).toBe(false);
  });
});