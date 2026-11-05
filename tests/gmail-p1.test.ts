import { describe, expect, it } from "vitest";
import {
  GMAIL_SCOPES,
  buildGmailConsentUrl,
  classifyGmailFailure,
  gmailCapabilities,
  gmailFromReady,
} from "@/lib/email/gmail";

describe("Gmail P1 pure contracts", () => {
  it("requests only OIDC identity and gmail.send", () => {
    expect(GMAIL_SCOPES).toEqual([
      "openid",
      "email",
      "profile",
      "https://www.googleapis.com/auth/gmail.send",
    ]);
  });

  it("builds an offline PKCE consent URL without inbox scopes", () => {
    const url = new URL(buildGmailConsentUrl({
      clientId: "client.apps.googleusercontent.com",
      redirectUri: "https://app.example.com/api/mail/google/callback",
      state: "state-token",
      codeChallenge: "challenge",
      loginHint: "owner@example.com",
    }));
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("scope")).toBe(GMAIL_SCOPES.join(" "));
    expect(url.searchParams.get("scope")).not.toContain("gmail.readonly");
    expect(url.searchParams.get("scope")).not.toContain("gmail.modify");
    expect(url.searchParams.get("login_hint")).toBe("owner@example.com");
  });

  it("classifies provider failures without assuming unknown success", () => {
    expect(classifyGmailFailure({ status: 401 })).toEqual({ state: "refresh_required", retryable: false });
    expect(classifyGmailFailure({ status: 403 })).toEqual({ state: "provider_blocked", retryable: false });
    expect(classifyGmailFailure({ status: 429, retryAfterSeconds: 30 })).toEqual({ state: "rate_limited", retryable: true, retryAfterSeconds: 30 });
    expect(classifyGmailFailure({ status: 503 })).toEqual({ state: "unknown", retryable: false });
  });

  it("requires active connection and a successful primary-address test", () => {
    expect(gmailFromReady({ status: "active", fromValidatedAt: new Date() })).toBe(true);
    expect(gmailFromReady({ status: "active", fromValidatedAt: null })).toBe(false);
    expect(gmailFromReady({ status: "reauth_required", fromValidatedAt: new Date() })).toBe(false);
  });

  it("advertises no delivery, complaint or reply-reading capability", () => {
    expect(gmailCapabilities()).toEqual({
      deliveryEvents: false,
      complaintEvents: false,
      sentCopy: true,
      readReplies: false,
    });
  });
});
