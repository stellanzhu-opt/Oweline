import { describe, it, expect } from "vitest";
import { evaluatePause, dueOffsets } from "@/lib/dunning/engine";

describe("evaluatePause (pure pause conditions)", () => {
  const ok = { invoiceStatus: "open", disputeOpen: false, suppressed: false, sendsLast24h: 0, promisedPaymentDate: null };

  it("sends when nothing blocks", () => {
    expect(evaluatePause(ok)).toBe("send");
  });

  it("pauses when a promised payment date is in the future", () => {
    expect(evaluatePause({ ...ok, promisedPaymentDate: new Date(Date.now() + 86_400_000) })).toBe("paused");
  });
  it("sends when the promised payment date has passed", () => {
    expect(evaluatePause({ ...ok, promisedPaymentDate: new Date(Date.now() - 86_400_000) })).toBe("send");
  });

  it("skips suppressed recipients", () => {
    expect(evaluatePause({ ...ok, suppressed: true })).toBe("skipped");
  });

  it("pauses when invoice is no longer open (paid/void/uncollectible)", () => {
    expect(evaluatePause({ ...ok, invoiceStatus: "paid" })).toBe("paused");
    expect(evaluatePause({ ...ok, invoiceStatus: "void" })).toBe("paused");
  });

  it("pauses during an open dispute", () => {
    expect(evaluatePause({ ...ok, disputeOpen: true })).toBe("paused");
  });

  it("pauses at the 24h send-frequency cap", () => {
    expect(evaluatePause({ ...ok, sendsLast24h: 4 })).toBe("send");
    expect(evaluatePause({ ...ok, sendsLast24h: 5 })).toBe("paused");
    expect(evaluatePause({ ...ok, sendsLast24h: 9 })).toBe("paused");
  });
});

describe("dueOffsets (pure schedule math)", () => {
  const anchor = new Date("2026-01-01T00:00:00Z");
  const offsets = [
    { offsetDays: 0, ruleId: "r0", requireApproval: true },
    { offsetDays: 7, ruleId: "r7", requireApproval: false },
    { offsetDays: 14, ruleId: "r14", requireApproval: false },
    { offsetDays: 30, ruleId: "r30", requireApproval: true },
  ];

  it("fires Day 0 immediately once the anchor is reached", () => {
    expect(dueOffsets(anchor, anchor, offsets).map((o) => o.ruleId)).toEqual(["r0"]);
  });

  it("fires Day 0 once a full day has passed", () => {
    const now = new Date(anchor.getTime() + 1.5 * 86_400_000);
    expect(dueOffsets(anchor, now, offsets).map((o) => o.ruleId)).toEqual(["r0"]);
  });

  it("fires cumulative offsets as days accrue", () => {
    const now = new Date(anchor.getTime() + 15 * 86_400_000);
    expect(dueOffsets(anchor, now, offsets).map((o) => o.ruleId)).toEqual(["r0", "r7", "r14"]);
  });

  it("fires everything past Day 30", () => {
    const now = new Date(anchor.getTime() + 45 * 86_400_000);
    expect(dueOffsets(anchor, now, offsets)).toHaveLength(4);
  });

  it("never fires for anchors in the future (not-yet-due invoices)", () => {
    const future = new Date(anchor.getTime() + 5 * 86_400_000);
    expect(dueOffsets(future, anchor, offsets)).toEqual([]);
  });
});



