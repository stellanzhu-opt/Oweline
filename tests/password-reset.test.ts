import { describe, expect, it } from "vitest";
import { isResetTokenUsable } from "@/lib/password-reset";

describe("isResetTokenUsable", () => {
  const now = new Date("2026-10-22T00:00:00Z");
  it("accepts an unexpired token", () => {
    expect(isResetTokenUsable(new Date(now.getTime() + 60_000), now)).toBe(true);
  });
  it("rejects expired and missing tokens", () => {
    expect(isResetTokenUsable(new Date(now.getTime() - 1), now)).toBe(false);
    expect(isResetTokenUsable(null, now)).toBe(false);
  });
});
