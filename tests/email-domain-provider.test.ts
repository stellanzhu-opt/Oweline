import { describe, expect, it } from "vitest";
import {
  getEmailDomainProvider,
  mapResendDomainStatus,
} from "@/lib/email/domain-provider";

describe("mapResendDomainStatus", () => {
  it("keeps every supported provider state", () => {
    expect(mapResendDomainStatus("not_started")).toBe("not_started");
    expect(mapResendDomainStatus("pending")).toBe("pending");
    expect(mapResendDomainStatus("partially_verified")).toBe("partially_verified");
    expect(mapResendDomainStatus("verified")).toBe("verified");
    expect(mapResendDomainStatus("failed")).toBe("failed");
    expect(mapResendDomainStatus("partially_failed")).toBe("partially_failed");
  });

  it("treats unknown provider states as failed rather than assuming verification", () => {
    expect(mapResendDomainStatus("mystery")).toBe("failed");
  });
});

describe("email domain provider selection", () => {
  it("uses a deterministic mock provider outside production when no live mode is requested", async () => {
    const provider = getEmailDomainProvider({
      NODE_ENV: "development",
      RESEND_MODE: "mock",
    } as NodeJS.ProcessEnv);
    const created = await provider.create("billing.example.com");
    expect(created.status).toBe("not_started");
    expect(created.records.length).toBeGreaterThanOrEqual(3);
    const verified = await provider.verify(created.id);
    expect(verified.status).toBe("verified");
    const key = await provider.createSendingKey(created.id, created.name);
    expect(key.keyId).toContain("key_mock");
    expect(key.token).toContain("re_mock");
    expect(provider.capabilities()).toEqual({
      deliveryEvents: true,
      complaintEvents: true,
      sentCopy: false,
      readReplies: false,
      idempotencyWindowSeconds: 86_400,
    });
    await expect(provider.revokeSendingKey(key.keyId)).resolves.toBeUndefined();
  });
});
