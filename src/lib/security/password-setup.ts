import { signToken, verifyToken } from "@/lib/crypto";
import { createEmailChallenge, OTP_TTL_MS, verifyEmailChallenge } from "./email-otp";

export const PASSWORD_SETUP_COOKIE = "cr_password_setup";

interface PasswordSetupContext {
  userId: string;
  sessionId: string;
  emailNorm: string;
}

interface PasswordSetupProof extends PasswordSetupContext {
  purpose: "password_setup";
  challengeId: string;
}

/** An existing session alone cannot add a new local sign-in credential. */
export async function createPasswordSetupChallenge(input: PasswordSetupContext & { ipHash?: string | null }) {
  const challenge = await createEmailChallenge({ purpose: "reset", emailNorm: input.emailNorm, userId: input.userId, ipHash: input.ipHash });
  const proof = signToken({ purpose: "password_setup", challengeId: challenge.id, userId: input.userId, sessionId: input.sessionId, emailNorm: input.emailNorm } satisfies PasswordSetupProof, OTP_TTL_MS);
  return { code: challenge.code, proof };
}

export async function verifyPasswordSetupCode(input: PasswordSetupContext & { proof: string; code: string }): Promise<boolean> {
  const proof = verifyToken<PasswordSetupProof>(input.proof);
  if (!proof || proof.purpose !== "password_setup" || !proof.challengeId || proof.userId !== input.userId || proof.sessionId !== input.sessionId || proof.emailNorm !== input.emailNorm) return false;
  const result = await verifyEmailChallenge({ challengeId: proof.challengeId, code: input.code, purpose: "reset", userId: input.userId, emailNorm: input.emailNorm });
  return result.ok;
}
