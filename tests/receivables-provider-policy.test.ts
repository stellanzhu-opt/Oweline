import { afterEach, expect, it, vi } from "vitest";
import { accountAllowsReceivables, assertTransportPurpose, receivablesPurposeApproved } from "@/lib/email/provider-policy";

const select = vi.hoisted(() => vi.fn());
vi.mock("@/db", () => ({
  db: { select: () => ({ from: () => ({ where: () => ({ limit: select }) }) }) },
}));
afterEach(() => {
  vi.unstubAllEnvs();
  select.mockReset();
});

it("requires current evidence for the actual provider and the commercial receivables purpose", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  const evidence = {
    provider: "resend", purpose: "commercial_receivables", reference: "approval-123",
    reviewedAt: "2026-11-30T12:00:00Z", expiresAt: "2026-12-03T12:00:00Z",
  };
  expect(receivablesPurposeApproved(undefined, "resend", now)).toBe(false);
  expect(receivablesPurposeApproved(evidence, "google", now)).toBe(false);
  expect(receivablesPurposeApproved({ ...evidence, purpose: "system" }, "resend", now)).toBe(false);
  expect(receivablesPurposeApproved({ ...evidence, expiresAt: now.toISOString() }, "resend", now)).toBe(false);
  expect(receivablesPurposeApproved({ ...evidence, revokedAt: now.toISOString() }, "resend", now)).toBe(false);
  expect(receivablesPurposeApproved(evidence, "resend", now)).toBe(true);
  const account = { provider: "resend", role: "merchant", enabled: true, policyStatus: "approved",
    reviewedAt: new Date(evidence.reviewedAt), receivablesApproval: evidence };
  expect(accountAllowsReceivables(account, "resend", "managed_esp", now)).toBe(true);
  expect(accountAllowsReceivables({ ...account, receivablesApproval: null }, "resend", "managed_esp", now)).toBe(false);
  expect(accountAllowsReceivables({ ...account, role: "byo_esp" }, "resend", "managed_esp", now)).toBe(false);
  expect(accountAllowsReceivables(account, "resend", "byo_esp", now)).toBe(false);
  expect(accountAllowsReceivables({ ...account, enabled: false }, "resend", "managed_esp", now)).toBe(false);
});

it("checks scope before real customer mail but preserves separate test and system purposes", async () => {
  const identity = { providerAccountId: "scope-account", provider: "resend", transportKind: "managed_esp" as const };
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("RESEND_MODE", "live");
  select.mockResolvedValue([{ provider: "resend", role: "merchant", enabled: true, policyStatus: "approved",
    reviewedAt: new Date(), receivablesApproval: null }]);
  await expect(assertTransportPurpose(undefined, identity)).rejects.toMatchObject({
    state: "definitely_rejected", code: "receivables_policy_blocked",
  });
  await expect(assertTransportPurpose("test", identity)).resolves.toBeUndefined();
  await expect(assertTransportPurpose("system", identity)).resolves.toBeUndefined();
  expect(select).toHaveBeenCalledTimes(1);
});
