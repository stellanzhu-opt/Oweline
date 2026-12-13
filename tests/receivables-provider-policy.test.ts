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
  const account = { provider: "google", role: "mailbox", enabled: true, policyStatus: "approved",
    reviewedAt: new Date(evidence.reviewedAt), receivablesApproval: { ...evidence, provider: "google" } };
  expect(accountAllowsReceivables(account, "google", "gmail_api", now)).toBe(true);
  expect(accountAllowsReceivables({ ...account, receivablesApproval: null }, "google", "gmail_api", now)).toBe(false);
  expect(accountAllowsReceivables({ ...account, role: "byo_esp" }, "google", "gmail_api", now)).toBe(false);
  expect(accountAllowsReceivables(account, "google", "byo_esp", now)).toBe(false);
  expect(accountAllowsReceivables({ ...account, enabled: false }, "google", "gmail_api", now)).toBe(false);
});

it.each([
  { provider: "resend", role: "merchant", transport: "managed_esp" },
  { provider: "byo_resend", role: "byo_esp", transport: "byo_esp" },
] as const)("blocks commercial receivables on $provider even with a stored approval", async ({ provider, role, transport }) => {
  const now = new Date();
  const approvedAccount = { provider, role, enabled: true, policyStatus: "approved", reviewedAt: now,
    receivablesApproval: { provider, purpose: "commercial_receivables", reference: "prior-record",
      reviewedAt: now.toISOString(), expiresAt: new Date(now.getTime() + 86_400_000).toISOString() } };
  expect(accountAllowsReceivables(approvedAccount, provider, transport, now)).toBe(false);
  vi.stubEnv("NODE_ENV", "production");
  select.mockResolvedValue([approvedAccount]);
  await expect(assertTransportPurpose("customer", { providerAccountId: "scope-account", provider, transportKind: transport }))
    .rejects.toMatchObject({ state: "definitely_rejected", code: "receivables_policy_blocked" });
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
