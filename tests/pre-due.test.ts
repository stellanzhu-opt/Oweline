import { describe, expect, it } from "vitest";
import { duePreDueOffsets } from "@/lib/dunning/engine";

const DAY = 86_400_000;
const due = new Date("2026-06-30T00:00:00.000Z");
const at = (daysBefore: number) => new Date(due.getTime() - daysBefore * DAY);
const rule = (offsetDays: number, id = `r${offsetDays}`) => ({ offsetDays, ruleId: id, requireApproval: true });

describe("duePreDueOffsets", () => {
  it("fires a 7-day reminder on the exact day", () => {
    expect(duePreDueOffsets(due, at(7), [rule(-7)]).map((r) => r.ruleId)).toEqual(["r-7"]);
  });

  it("fires a 7-day reminder when the cycle runs late", () => {
    expect(duePreDueOffsets(due, at(5), [rule(-7)]).map((r) => r.ruleId)).toEqual(["r-7"]);
  });

  it("does not fire before the window opens", () => {
    expect(duePreDueOffsets(due, at(8), [rule(-7)])).toEqual([]);
  });

  it("fires multiple reminders once each window opens", () => {
    expect(duePreDueOffsets(due, at(3), [rule(-7), rule(-3)]).map((r) => r.ruleId).sort()).toEqual(["r-3", "r-7"]);
  });

  it("never fires on the due date itself", () => {
    expect(duePreDueOffsets(due, due, [rule(-7), rule(-1)])).toEqual([]);
  });

  it("never fires after the due date", () => {
    expect(duePreDueOffsets(due, new Date(due.getTime() + DAY), [rule(-1)])).toEqual([]);
  });

  it("ignores non-negative offsets", () => {
    expect(duePreDueOffsets(due, at(1), [rule(0), rule(7)])).toEqual([]);
  });
});
