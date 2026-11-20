import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  risk: vi.fn(async () => true),
  verify: vi.fn(async () => false),
  rows: vi.fn(async () => [{ id: "user-1", email: "owner@example.com", passwordHash: "fixture", status: "active", mfaEnabled: false }]),
}));
vi.mock("@/db", () => ({ getReadyDb: vi.fn(), db: { select: () => ({ from: () => ({ where: () => ({ limit: mocks.rows }) }) }) } }));
vi.mock("@/lib/security/login-risk", () => ({ shouldRequireLoginTurnstile: mocks.risk }));
vi.mock("@/lib/security/turnstile", () => ({ verifyTurnstile: mocks.verify }));
vi.mock("@/lib/security/rate-limit", () => ({ consumeRateLimit: async () => ({ allowed: true }), RATE_LIMITS: {} }));
vi.mock("@/lib/security/events", () => ({ recordSecurityEvent: vi.fn() }));
vi.mock("@/lib/crypto", () => ({ hashIdentifier: () => "hash", verifyPassword: async () => true }));
import { authenticateCredentials } from "@/lib/security/credentials";

beforeEach(() => { vi.clearAllMocks(); mocks.risk.mockResolvedValue(true); mocks.verify.mockResolvedValue(false); });

it("enforces the risk challenge inside the shared credentials boundary", async () => {
  await expect(authenticateCredentials("owner@example.com", "a-valid-password", { ip: "127.0.0.1", turnstileToken: "proof" })).rejects.toThrow("login_turnstile_required");
  expect(mocks.verify).toHaveBeenCalledWith("proof", "login", { ip: "127.0.0.1" });
  expect(mocks.rows).not.toHaveBeenCalled();
});

it("accepts valid bot proof without a second verification in a page action", async () => {
  mocks.verify.mockResolvedValue(true);
  expect(await authenticateCredentials("owner@example.com", "a-valid-password", { turnstileToken: "proof" })).toMatchObject({ id: "user-1" });
  expect(mocks.verify).toHaveBeenCalledTimes(1);
});
