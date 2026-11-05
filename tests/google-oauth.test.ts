import { describe, expect, it } from "vitest";
import {
  canUnlinkGoogleAccount,
  getGoogleIdentity,
  isValidPendingOAuth,
  pendingOAuthPath,
  type PendingOAuthState,
} from "@/lib/security/oauth";

describe("Google OAuth identity validation", () => {
  const account = { provider: "google", providerAccountId: "google-sub-123" };
  const profile = {
    sub: "google-sub-123",
    email: "Founder@Example.com",
    email_verified: true,
    name: "Founder",
  };

  it("accepts only a verified Google email and normalized provider subject", () => {
    expect(getGoogleIdentity(account, profile)).toEqual({
      provider: "google",
      providerAccountId: "google-sub-123",
      email: "founder@example.com",
      name: "Founder",
    });
  });

  it("rejects unverified, missing-sub, and non-Google identities", () => {
    expect(getGoogleIdentity(account, { ...profile, email_verified: false })).toBeNull();
    expect(getGoogleIdentity(account, { ...profile, sub: "" })).toBeNull();
    expect(getGoogleIdentity({ ...account, provider: "github" }, profile)).toBeNull();
    expect(getGoogleIdentity(account, { ...profile, email: "invalid" })).toBeNull();
  });
});

describe("Pending OAuth state", () => {
  const now = 1_800_000_000_000;
  const pending: PendingOAuthState = {
    kind: "signup",
    email: "founder@example.com",
    providerAccountId: "google-sub-123",
    expiresAt: now + 60_000,
  };

  it("accepts only a non-expired supported pending state", () => {
    expect(isValidPendingOAuth(pending, now)).toBe(true);
    expect(isValidPendingOAuth({ ...pending, expiresAt: now }, now)).toBe(false);
    expect(isValidPendingOAuth({ ...pending, kind: "unknown" as never }, now)).toBe(false);
  });

  it("requires a user id for login and MFA states", () => {
    expect(isValidPendingOAuth({ ...pending, kind: "login" }, now)).toBe(false);
    expect(isValidPendingOAuth({ ...pending, kind: "login", userId: "u1" }, now)).toBe(true);
    expect(isValidPendingOAuth({ ...pending, kind: "mfa", userId: "u1", challengeToken: "c1" }, now)).toBe(true);
  });

  it("allows an unverified Google conflict without reflecting an email", () => {
    expect(isValidPendingOAuth({
      ...pending,
      kind: "conflict",
      email: "",
      error: "google_unverified",
    }, now)).toBe(true);
  });
});

describe("Pending OAuth routing", () => {
  const base: PendingOAuthState = {
    kind: "signup",
    email: "founder@example.com",
    providerAccountId: "google-sub-123",
    expiresAt: Date.now() + 60_000,
  };

  it("routes each supported state to an internal path", () => {
    expect(pendingOAuthPath(null)).toBe("/login?error=google_pending");
    expect(pendingOAuthPath(base)).toBe("/signup/complete?oauth=1");
    expect(pendingOAuthPath({ ...base, kind: "mfa", userId: "u1", challengeToken: "c1" })).toBe("/login/mfa");
    expect(pendingOAuthPath({ ...base, kind: "login", userId: "u1" })).toBe("/dashboard");
  });

  it("only reflects allow-listed conflict errors", () => {
    expect(pendingOAuthPath({ ...base, kind: "conflict", error: "google_account_exists" }))
      .toBe("/login?error=google_account_exists");
    expect(pendingOAuthPath({ ...base, kind: "conflict", error: "https://evil.example" }))
      .toBe("/login?error=google_failed");
  });
});

describe("Google account unlink safety", () => {
  it("prevents removing the last available sign-in method", () => {
    expect(canUnlinkGoogleAccount({ passwordHash: null, otherLinkedProviders: 0 })).toBe(false);
    expect(canUnlinkGoogleAccount({ passwordHash: "salt:hash", otherLinkedProviders: 0 })).toBe(true);
    expect(canUnlinkGoogleAccount({ passwordHash: null, otherLinkedProviders: 1 })).toBe(true);
  });
});
