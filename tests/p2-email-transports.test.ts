import { describe, expect, it } from "vitest";
import {
  GRAPH_SCOPES,
  buildMicrosoftConsentUrl,
  classifyGraphFailure,
  pickMicrosoftPrimaryEmail,
} from "@/lib/email/microsoft";
import {
  classifySmtpFailure,
  getSmtpPreset,
  isPrivateOrUnsafeAddress,
  smtpAddressMatchesPreset,
} from "@/lib/email/smtp";
import {
  capabilitiesForTransport,
  liveModeForTransport,
} from "@/lib/email/transport";
import { classifyResendFailure } from "@/lib/email/transport-router";

describe("P2 Microsoft Graph transport", () => {
  it("requests only identity, User.Read and delegated Mail.Send scopes", () => {
    expect(GRAPH_SCOPES).toEqual([
      "openid",
      "profile",
      "email",
      "offline_access",
      "User.Read",
      "https://graph.microsoft.com/Mail.Send",
    ]);
    const url = new URL(buildMicrosoftConsentUrl({
      clientId: "client",
      tenant: "common",
      redirectUri: "https://app.example.com/api/mail/microsoft/callback",
      state: "state",
      nonce: "nonce",
      codeChallenge: "challenge",
      loginHint: "owner@example.com",
    }));
    expect(url.searchParams.get("scope")).not.toContain("Mail.Read");
    expect(url.searchParams.get("scope")).not.toContain("Mail.Send.Shared");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  });

  it("classifies provider failures without claiming delivery", () => {
    expect(classifyGraphFailure({ status: 401 })).toEqual({
      state: "reauth_required",
      retryable: false,
    });
    expect(classifyGraphFailure({ status: 403 })).toEqual({
      state: "provider_blocked",
      retryable: false,
    });
    expect(classifyGraphFailure({ status: 429, retryAfterSeconds: 30 })).toEqual({
      state: "rate_limited",
      retryable: true,
      retryAfterSeconds: 30,
    });
  });

  it("uses mail before UPN and rejects non-address values", () => {
    expect(pickMicrosoftPrimaryEmail({
      mail: "billing@example.com",
      userPrincipalName: "owner@tenant.example",
    })).toBe("billing@example.com");
    expect(pickMicrosoftPrimaryEmail({
      mail: null,
      userPrincipalName: "owner@tenant.example",
    })).toBe("owner@tenant.example");
    expect(pickMicrosoftPrimaryEmail({ mail: "", userPrincipalName: "not-an-email" })).toBeNull();
  });
});

describe("P2 fixed-provider SMTP transport", () => {
  it("uses only code-defined providers and keeps 139 disabled", () => {
    expect(getSmtpPreset("qq")?.host).toBe("smtp.qq.com");
    expect(getSmtpPreset("qq")?.port).toBe(465);
    expect(getSmtpPreset("139")?.enabled).toBe(false);
    expect(getSmtpPreset("arbitrary-host")).toBeNull();
  });

  it("rejects private, loopback, link-local, CGNAT and metadata addresses", () => {
    for (const address of [
      "127.0.0.1",
      "10.1.2.3",
      "172.16.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "::1",
      "fd00::1",
      "fe80::1",
    ]) {
      expect(isPrivateOrUnsafeAddress(address), address).toBe(true);
    }
    expect(isPrivateOrUnsafeAddress("8.8.8.8")).toBe(false);
    expect(isPrivateOrUnsafeAddress("2606:4700:4700::1111")).toBe(false);
  });

  it("restricts preset addresses and classifies auth/TLS failures", () => {
    const qq = getSmtpPreset("qq");
    expect(qq).not.toBeNull();
    expect(smtpAddressMatchesPreset(qq!, "owner@qq.com")).toBe(true);
    expect(smtpAddressMatchesPreset(qq!, "owner@example.com")).toBe(false);
    expect(classifySmtpFailure({ code: "EAUTH" })).toEqual({
      state: "definitely_rejected",
      code: "smtp_auth_failed",
    });
    expect(classifySmtpFailure({ code: "ETIMEDOUT" })).toEqual({
      state: "unknown",
      code: "smtp_result_unknown",
    });
    expect(classifySmtpFailure({ code: "UNEXPECTED_SOCKET_CLOSE" })).toEqual({
      state: "unknown",
      code: "smtp_result_unknown",
    });
  });
});

describe("P2 managed ESP failure classification", () => {
  it("retries rate limits but never treats quota or unknown results as accepted", () => {
    const now = new Date("2026-11-02T12:00:00Z");
    expect(classifyResendFailure({ name: "rate_limit_exceeded", statusCode: 429 }, now)).toEqual({
      state: "definitely_rejected",
      code: "resend_rate_limited",
      retryAt: new Date("2026-11-02T12:01:00Z"),
    });
    expect(classifyResendFailure({ name: "monthly_quota_exceeded", statusCode: 429 }, now)).toEqual({
      state: "definitely_rejected",
      code: "resend_quota_exceeded",
    });
    expect(classifyResendFailure({ name: "internal_server_error", statusCode: 500 }, now)).toEqual({
      state: "unknown",
      code: "resend_result_unknown",
    });
    expect(classifyResendFailure({ name: "validation_error", statusCode: 422 }, now)).toEqual({
      state: "definitely_rejected",
      code: "validation_error",
    });
  });
});

describe("P2 transport capability matrix", () => {
  it("does not overstate Graph or SMTP delivery capabilities", () => {
    expect(capabilitiesForTransport("graph")).toMatchObject({
      deliveryEvents: false,
      complaintEvents: false,
      sentCopy: true,
      readReplies: false,
    });
    expect(capabilitiesForTransport("smtp")).toMatchObject({
      deliveryEvents: false,
      complaintEvents: false,
      readReplies: false,
    });
  });

  it("selects live mode per transport instead of using Stripe mode", () => {
    expect(liveModeForTransport("graph", { NODE_ENV: "development", GRAPH_SEND_MODE: "live" })).toBe(true);
    expect(liveModeForTransport("smtp", { NODE_ENV: "development", SMTP_SEND_MODE: "mock" })).toBe(false);
    expect(liveModeForTransport("managed_esp", { NODE_ENV: "development", RESEND_MODE: "live" })).toBe(true);
  });
});
