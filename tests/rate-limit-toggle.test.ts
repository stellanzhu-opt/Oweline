import { describe, expect, it } from "vitest";
import { isRateLimitDisabled } from "@/lib/security/rate-limit";

describe("isRateLimitDisabled", () => {
  it("is off by default", () => {
    expect(isRateLimitDisabled({ NODE_ENV: "development" })).toBe(false);
  });

  it("can be enabled for local E2E runs", () => {
    expect(isRateLimitDisabled({ NODE_ENV: "development", E2E_DISABLE_RATE_LIMIT: "1" })).toBe(true);
    expect(isRateLimitDisabled({ NODE_ENV: "test", E2E_DISABLE_RATE_LIMIT: "1" })).toBe(true);
  });

  it("can never be enabled in production", () => {
    expect(isRateLimitDisabled({ NODE_ENV: "production", E2E_DISABLE_RATE_LIMIT: "1" })).toBe(false);
  });
});
