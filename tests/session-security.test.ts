import { describe, expect, it } from "vitest";
import { hasRecentStepUp } from "@/lib/security/step-up";

describe("sensitive-action step-up", () => {
  const now = Date.now();

  it("does not require step-up when MFA is disabled", () => {
    expect(hasRecentStepUp({
      user: { mfaEnabled: false },
      session: { mfaAt: null },
    }, 15 * 60_000)).toBe(true);
  });

  it("requires a recent MFA timestamp for MFA-enabled users", () => {
    expect(hasRecentStepUp({
      user: { mfaEnabled: true },
      session: { mfaAt: null },
    })).toBe(false);
    expect(hasRecentStepUp({
      user: { mfaEnabled: true },
      session: { mfaAt: new Date(now - 20 * 60_000) },
    })).toBe(false);
    expect(hasRecentStepUp({
      user: { mfaEnabled: true },
      session: { mfaAt: new Date(now - 5 * 60_000) },
    })).toBe(true);
  });
});
