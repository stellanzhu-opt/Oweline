import { describe, expect, it } from "vitest";
import {
  buildFromHeader,
  domainsOverlap,
  extractPlatformFrom,
  isPublicEmailDomain,
  isSenderDomainReady,
  isVerifiedSendingDomain,
  normalizeSenderDomain,
  normalizeSenderLocalPart,
  selectSenderSource,
  senderIdentityChanged,
} from "@/lib/email/sending-identity";
import {
  isMailboxReadyForCustomer,
  isMailboxTestable,
  mailboxValidationOrigin,
  withMailboxValidationOrigin,
} from "@/lib/email/mailbox-readiness";

describe("normalizeSenderDomain", () => {
  it("accepts a normalized DNS domain", () => {
    expect(normalizeSenderDomain(" Billing.Example.COM ")).toEqual({
      ok: true,
      domain: "billing.example.com",
    });
  });

  it("rejects URLs, email addresses, IPs and malformed domains", () => {
    expect(normalizeSenderDomain("https://example.com").ok).toBe(false);
    expect(normalizeSenderDomain("billing@example.com").ok).toBe(false);
    expect(normalizeSenderDomain("127.0.0.1").ok).toBe(false);
    expect(normalizeSenderDomain("localhost").ok).toBe(false);
    expect(normalizeSenderDomain("bad_domain.example").ok).toBe(false);
  });

  it("rejects public mailbox domains that a tenant cannot authenticate", () => {
    expect(isPublicEmailDomain("gmail.com")).toBe(true);
    expect(isPublicEmailDomain("outlook.com")).toBe(true);
    expect(isPublicEmailDomain("qq.com")).toBe(true);
    expect(isPublicEmailDomain("139.com")).toBe(true);
    expect(isPublicEmailDomain("acme.com")).toBe(false);
    expect(normalizeSenderDomain("gmail.com").ok).toBe(false);
  });
});

describe("normalizeSenderLocalPart", () => {
  it("accepts the documented billing-style local parts", () => {
    expect(normalizeSenderLocalPart("billing")).toBe("billing");
    expect(normalizeSenderLocalPart("accounts-receivable")).toBe("accounts-receivable");
    expect(normalizeSenderLocalPart("ar.team")).toBe("ar.team");
  });

  it("rejects header injection and unsupported characters", () => {
    expect(normalizeSenderLocalPart("billing\r\nBcc: victim@example.com")).toBeNull();
    expect(normalizeSenderLocalPart("billing+alerts")).toBeNull();
    expect(normalizeSenderLocalPart("")).toBeNull();
  });
});

describe("buildFromHeader", () => {
  it("sanitizes the display name and produces a valid mailbox header", () => {
    expect(buildFromHeader('Acme "Billing"\r\n', "billing", "mail.acme.com")).toBe(
      '"Acme Billing" <billing@mail.acme.com>',
    );
  });
});

describe("sending domain readiness", () => {
  it("only enables custom sending for verified domains", () => {
    expect(isVerifiedSendingDomain("verified")).toBe(true);
    expect(isVerifiedSendingDomain("pending")).toBe(false);
    expect(isVerifiedSendingDomain("partially_verified")).toBe(false);
    expect(isVerifiedSendingDomain("failed")).toBe(false);
  });

  it("detects sender identity changes that invalidate approval snapshots", () => {
    const original = {
      fromEmail: "billing@acme.com",
      fromName: "Acme",
      replyToEmail: "ar@acme.com",
      source: "custom_domain" as const,
    };
    expect(senderIdentityChanged(original, { ...original })).toBe(false);
    expect(senderIdentityChanged(original, { ...original, replyToEmail: "other@acme.com" })).toBe(true);
    expect(senderIdentityChanged(original, { ...original, source: "platform" as const })).toBe(true);
  });

  it("detects parent-child domain overlap across tenants", () => {
    expect(domainsOverlap("example.com", "mail.example.com")).toBe(true);
    expect(domainsOverlap("mail.example.com", "example.com")).toBe(true);
    expect(domainsOverlap("example.com", "example.net")).toBe(false);
    expect(domainsOverlap("a.example.com", "b.example.com")).toBe(false);
  });

  it("requires ownership, provider verification, fresh health and policy approval", () => {
    const now = new Date("2026-11-02T12:00:00Z");
    const base = {
      ownershipVerifiedAt: new Date("2026-11-01T00:00:00Z"),
      status: "verified",
      lastCheckedAt: new Date("2026-11-02T10:00:00Z"),
      healthStatus: "fresh",
      policyApproved: true,
      now,
    };
    expect(isSenderDomainReady(base)).toBe(true);
    expect(isSenderDomainReady({ ...base, ownershipVerifiedAt: null })).toBe(false);
    expect(isSenderDomainReady({ ...base, policyApproved: false })).toBe(false);
    expect(isSenderDomainReady({ ...base, lastCheckedAt: new Date("2026-10-30T00:00:00Z") })).toBe(false);
    expect(isSenderDomainReady({ ...base, healthStatus: undefined })).toBe(false);
    expect(isSenderDomainReady({ ...base, releasedAt: new Date() })).toBe(false);
  });
});

describe("selectSenderSource", () => {
  it("uses an explicit connection override before the organization default", () => {
    expect(selectSenderSource({
      customAllowed: true,
      overrideMode: "custom_domain",
      orgMode: "platform",
    })).toBe("custom_domain");
  });

  it("pauses instead of silently falling back when custom sending is no longer allowed", () => {
    expect(selectSenderSource({
      customAllowed: false,
      overrideMode: "inherit",
      orgMode: "custom_domain",
    })).toBe("unavailable");
    expect(selectSenderSource({
      customAllowed: false,
      overrideMode: "custom_domain",
      orgMode: "platform",
    })).toBe("unavailable");
  });

  it("uses the platform sender when both scopes explicitly select it", () => {
    expect(selectSenderSource({
      customAllowed: true,
      overrideMode: "inherit",
      orgMode: "platform",
    })).toBe("platform");
  });

  it("requires mailbox entitlement for an inherited Gmail identity", () => {
    expect(selectSenderSource({
      customAllowed: true,
      mailboxAllowed: false,
      overrideMode: "inherit",
      orgMode: "mailbox",
    })).toBe("unavailable");
    expect(selectSenderSource({
      customAllowed: true,
      mailboxAllowed: true,
      overrideMode: "mailbox",
      orgMode: "platform",
    })).toBe("mailbox");
  });
});

describe("extractPlatformFrom", () => {
  it("extracts display name and email from the platform sender", () => {
    expect(extractPlatformFrom("Oweline <billing@oweline.com>")).toEqual({
      email: "billing@oweline.com",
      name: "Oweline",
    });
  });
});


describe("mailbox validation readiness", () => {
  const now = new Date("2026-11-02T12:00:00Z");
  const base = {
    status: "active",
    fromValidatedAt: new Date("2026-11-02T10:00:00Z"),
    healthStatus: "fresh",
    lastHealthCheckedAt: new Date("2026-11-02T11:00:00Z"),
    capabilitiesJson: { validationOrigin: "live" },
  };

  it("requires a live test, fresh health, and an existing credential", () => {
    expect(isMailboxReadyForCustomer(base, 1, now)).toBe(true);
    expect(isMailboxReadyForCustomer({ ...base, capabilitiesJson: { validationOrigin: "mock" } }, 1, now)).toBe(false);
    expect(isMailboxReadyForCustomer({ ...base, capabilitiesJson: {} }, 1, now)).toBe(false);
    expect(isMailboxReadyForCustomer(base, null, now)).toBe(false);
    expect(isMailboxReadyForCustomer({ ...base, healthStatus: "stale" }, 1, now)).toBe(false);
    expect(isMailboxReadyForCustomer({ ...base, lastHealthCheckedAt: new Date("2026-10-31T11:00:00Z") }, 1, now)).toBe(false);
  });

  it("allows a connected mailbox to run a non-customer test without granting customer readiness", () => {
    expect(isMailboxTestable({ status: "pending_validation", healthStatus: "mock_validated" }, 1)).toBe(true);
    expect(isMailboxReadyForCustomer({
      ...base,
      status: "pending_validation",
      fromValidatedAt: null,
      healthStatus: "mock_validated",
      capabilitiesJson: { validationOrigin: "mock" },
    }, 1, now)).toBe(false);
  });

  it("writes validation origin without dropping capability metadata", () => {
    const capabilities = withMailboxValidationOrigin({ sentCopy: true }, "live");
    expect(capabilities).toEqual({ sentCopy: true, validationOrigin: "live" });
    expect(mailboxValidationOrigin(capabilities)).toBe("live");
  });
});
