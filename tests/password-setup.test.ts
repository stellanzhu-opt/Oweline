import { beforeEach, describe, expect, it, vi } from "vitest";
import { signToken } from "@/lib/crypto";
import { createPasswordSetupChallenge, verifyPasswordSetupCode } from "@/lib/security/password-setup";

const mocks = vi.hoisted(() => ({ create: vi.fn(), verify: vi.fn() }));
vi.mock("@/lib/security/email-otp", () => ({
  OTP_TTL_MS: 600_000,
  createEmailChallenge: mocks.create,
  verifyEmailChallenge: mocks.verify,
}));
const owner = { userId: "owner", sessionId: "session", emailNorm: "owner@example.com" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.create.mockResolvedValue({ id: "challenge", code: "123456" });
  mocks.verify.mockResolvedValue({ ok: true });
});

describe("first password mailbox proof", () => {
  it("requires a freshly issued proof before accepting a code", async () => {
    expect(await verifyPasswordSetupCode({ ...owner, proof: "", code: "123456" })).toBe(false);
    expect(mocks.verify).not.toHaveBeenCalled();
  });

  it("binds the proof and the atomic OTP consumer to the account, session and mailbox", async () => {
    const challenge = await createPasswordSetupChallenge(owner);
    expect(challenge.code).toBe("123456");
    expect(await verifyPasswordSetupCode({ ...owner, proof: challenge.proof, code: "123456" })).toBe(true);
    expect(mocks.verify).toHaveBeenCalledWith({ challengeId: "challenge", code: "123456", purpose: "reset", userId: owner.userId, emailNorm: owner.emailNorm });
  });

  it.each([
    { userId: "other" },
    { sessionId: "other" },
    { emailNorm: "other@example.com" },
  ])("does not consume a proof in a different context: %j", async (override) => {
    const challenge = await createPasswordSetupChallenge(owner);
    expect(await verifyPasswordSetupCode({ ...owner, ...override, proof: challenge.proof, code: "123456" })).toBe(false);
    expect(mocks.verify).not.toHaveBeenCalled();
  });

  it("rejects expired and differently scoped proofs", async () => {
    for (const payload of [
      { ...owner, purpose: "password_setup", challengeId: "challenge", exp: Date.now() - 1 },
      { ...owner, purpose: "signup", challengeId: "challenge" },
    ]) {
      expect(await verifyPasswordSetupCode({ ...owner, proof: signToken(payload), code: "123456" })).toBe(false);
    }
    expect(mocks.verify).not.toHaveBeenCalled();
  });

  it("rejects consumed or invalid codes from the OTP consumer", async () => {
    mocks.verify.mockResolvedValue({ ok: false, reason: "consumed" });
    const challenge = await createPasswordSetupChallenge(owner);
    expect(await verifyPasswordSetupCode({ ...owner, proof: challenge.proof, code: "123456" })).toBe(false);
  });
});
