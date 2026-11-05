import { describe, expect, it } from "vitest";
import {
  isUniqueViolation,
  isRestrictedKey,
  maskSecret,
  requiresWebhookSecret,
  validateByoKey,
} from "@/lib/stripe/byo-key";

describe("isRestrictedKey", () => {
  it("accepts live and test restricted keys", () => {
    expect(isRestrictedKey("rk_live_51H8abcDEF")).toBe(true);
    expect(isRestrictedKey("rk_test_51H8abcDEF")).toBe(true);
  });

  it("rejects secret keys, publishable keys and garbage", () => {
    expect(isRestrictedKey("sk_live_51H8abcDEF")).toBe(false);
    expect(isRestrictedKey("pk_live_51H8abcDEF")).toBe(false);
    expect(isRestrictedKey("hello")).toBe(false);
    expect(isRestrictedKey("")).toBe(false);
  });
});

describe("maskSecret", () => {
  it("keeps only the last four characters", () => {
    expect(maskSecret("rk_live_51H8abcDEFGH")).toBe("••••EFGH");
  });

  it("handles short values without leaking them", () => {
    expect(maskSecret("ab")).toBe("••••");
    expect(maskSecret("")).toBe("••••");
  });
});

describe("validateByoKey", () => {
  it("accepts a plausible restricted key", () => {
    expect(validateByoKey("rk_live_" + "a".repeat(40)).ok).toBe(true);
  });

  it("rejects a publishable key with a clear reason", () => {
    const result = validateByoKey("pk_live_" + "a".repeat(40));
    expect(result).toEqual({ ok: false, reason: "not_restricted_key" });
  });

  it("rejects a full secret key because it grants write access", () => {
    const result = validateByoKey("sk_live_" + "a".repeat(40));
    expect(result).toEqual({ ok: false, reason: "secret_key_rejected" });
  });

  it("rejects truncated keys", () => {
    expect(validateByoKey("rk_live_short")).toEqual({ ok: false, reason: "too_short" });
  });

  it("trims surrounding whitespace before validating", () => {
    expect(validateByoKey("  rk_test_" + "b".repeat(40) + "  ").ok).toBe(true);
  });

  it("rejects live keys when the environment expects test mode", () => {
    expect(validateByoKey("rk_live_" + "a".repeat(40), { expectedLivemode: false })).toEqual({
      ok: false,
      reason: "live_key_not_allowed",
    });
  });

  it("rejects test keys when the environment expects live mode", () => {
    expect(validateByoKey("rk_test_" + "a".repeat(40), { expectedLivemode: true })).toEqual({
      ok: false,
      reason: "test_key_not_allowed",
    });
  });
});

describe("requiresWebhookSecret", () => {
  it("treats a blank webhook secret as absent", () => {
    expect(requiresWebhookSecret(undefined)).toBe(true);
    expect(requiresWebhookSecret("   ")).toBe(true);
    expect(requiresWebhookSecret("whsec_123")).toBe(false);
  });
});

describe("isUniqueViolation", () => {
  it("recognizes a PostgreSQL unique violation without exposing its message", () => {
    expect(isUniqueViolation({ code: "23505" })).toBe(true);
    expect(isUniqueViolation({ cause: { code: "23505" } })).toBe(true);
  });

  it("does not classify unrelated errors as account conflicts", () => {
    expect(isUniqueViolation(new Error("network failure"))).toBe(false);
    expect(isUniqueViolation({ code: "23503" })).toBe(false);
  });
});
