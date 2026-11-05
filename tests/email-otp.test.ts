import { describe, expect, it } from "vitest";
import {
  OTP_LENGTH,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
  generateOtpCode,
  hashOtpCode,
  verifyOtpHash,
} from "@/lib/security/email-otp";

describe("generateOtpCode", () => {
  it("always produces six digits", () => {
    for (let i = 0; i < 200; i++) {
      const code = generateOtpCode();
      expect(code).toHaveLength(OTP_LENGTH);
      expect(code).toMatch(/^[0-9]{6}$/);
    }
  });

  it("does not return the same value every time", () => {
    const codes = new Set(Array.from({ length: 50 }, () => generateOtpCode()));
    expect(codes.size).toBeGreaterThan(1);
  });
});

describe("hashOtpCode", () => {
  it("is deterministic for the same challenge and code", () => {
    expect(hashOtpCode("123456", "c1")).toBe(hashOtpCode("123456", "c1"));
  });

  it("changes with the challenge id", () => {
    expect(hashOtpCode("123456", "c1")).not.toBe(hashOtpCode("123456", "c2"));
  });

  it("changes with the code", () => {
    expect(hashOtpCode("123456", "c1")).not.toBe(hashOtpCode("123457", "c1"));
  });
});

describe("verifyOtpHash", () => {
  it("accepts the matching code", () => {
    expect(verifyOtpHash("654321", "c1", hashOtpCode("654321", "c1"))).toBe(true);
  });

  it("rejects a wrong code", () => {
    expect(verifyOtpHash("000000", "c1", hashOtpCode("654321", "c1"))).toBe(false);
  });

  it("rejects a hash from another challenge", () => {
    expect(verifyOtpHash("654321", "c2", hashOtpCode("654321", "c1"))).toBe(false);
  });
});

describe("OTP policy constants", () => {
  it("uses the agreed window and limits", () => {
    expect(OTP_TTL_MS).toBe(10 * 60_000);
    expect(OTP_MAX_ATTEMPTS).toBe(5);
    expect(OTP_RESEND_COOLDOWN_MS).toBe(60_000);
  });
});
