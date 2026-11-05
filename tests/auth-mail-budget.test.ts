import { describe, expect, it } from "vitest";
import { authMailDailyBudget } from "@/lib/email/auth-mail";

describe("authMailDailyBudget", () => {
  it("uses the configured value", () => {
    expect(authMailDailyBudget({ AUTH_MAIL_DAILY_BUDGET: "500" })).toBe(500);
  });

  it("falls back to 100 outside production", () => {
    expect(authMailDailyBudget({ NODE_ENV: "development" })).toBe(100);
  });

  it("returns zero in production when unconfigured (fail closed)", () => {
    expect(authMailDailyBudget({ NODE_ENV: "production" })).toBe(0);
  });

  it("ignores invalid values", () => {
    expect(authMailDailyBudget({ NODE_ENV: "development", AUTH_MAIL_DAILY_BUDGET: "abc" })).toBe(100);
    expect(authMailDailyBudget({ NODE_ENV: "development", AUTH_MAIL_DAILY_BUDGET: "-5" })).toBe(100);
  });
});
