import crypto from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { authChallenges } from "@/db/schema";

export const OTP_LENGTH = 6;
export const OTP_TTL_MS = 10 * 60_000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_MS = 60_000;

export type OtpPurpose = "signup" | "login" | "reset";

export interface EmailChallenge {
  id: string;
  purpose: OtpPurpose;
  emailNorm: string;
  userId: string | null;
  attempts: number;
  expiresAt: Date;
  consumedAt: Date | null;
}

function otpKey(): Buffer {
  const configured = process.env.OTP_HMAC_KEY?.trim();
  const base = configured || process.env.ENCRYPTION_KEY || "charget-dev-otp-key";
  return crypto.createHash("sha256").update(`otp:${base}`).digest();
}

export function generateOtpCode(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(OTP_LENGTH, "0");
}

export function hashOtpCode(code: string, challengeId: string): string {
  return crypto.createHmac("sha256", otpKey()).update(`${challengeId}:${code}`).digest("hex");
}

export function verifyOtpHash(code: string, challengeId: string, expectedHex: string): boolean {
  const computed = Buffer.from(hashOtpCode(code, challengeId), "hex");
  const expected = Buffer.from(expectedHex, "hex");
  return computed.length === expected.length && crypto.timingSafeEqual(computed, expected);
}

/** Retires any still-open challenge for this email/purpose (used on every resend). */
export async function invalidateOpenChallenges(emailNorm: string, purpose: OtpPurpose): Promise<void> {
  await db
    .update(authChallenges)
    .set({ consumedAt: new Date() })
    .where(and(
      eq(authChallenges.emailNorm, emailNorm),
      eq(authChallenges.purpose, purpose),
      isNull(authChallenges.consumedAt),
    ));
}

export async function latestChallengeAt(emailNorm: string, purpose: OtpPurpose): Promise<Date | null> {
  const [row] = await db
    .select({ createdAt: authChallenges.createdAt })
    .from(authChallenges)
    .where(and(eq(authChallenges.emailNorm, emailNorm), eq(authChallenges.purpose, purpose)))
    .orderBy(desc(authChallenges.createdAt))
    .limit(1);
  return row?.createdAt ?? null;
}

export async function createEmailChallenge(input: {
  purpose: OtpPurpose;
  emailNorm: string;
  userId?: string | null;
  ipHash?: string | null;
}): Promise<{ id: string; code: string }> {
  await invalidateOpenChallenges(input.emailNorm, input.purpose);
  const id = crypto.randomUUID();
  const code = generateOtpCode();
  await db.insert(authChallenges).values({
    id,
    purpose: input.purpose,
    emailNorm: input.emailNorm,
    userId: input.userId ?? null,
    codeHmac: hashOtpCode(code, id),
    expiresAt: new Date(Date.now() + OTP_TTL_MS),
    createdIpHash: input.ipHash ?? null,
  });
  return { id, code };
}

export type ChallengeVerdict =
  | { ok: true; challenge: EmailChallenge }
  | { ok: false; reason: "not_found" | "consumed" | "expired" | "too_many_attempts" | "wrong_code" };

/**
 * Verifies a code. Attempts are incremented inside the transaction and the
 * result is returned AFTER commit, so a failed attempt is never rolled back.
 */
export async function verifyEmailChallenge(input: {
  challengeId: string;
  code: string;
  purpose: OtpPurpose;
  userId?: string;
  emailNorm?: string;
}): Promise<ChallengeVerdict> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(authChallenges)
      .where(and(
        eq(authChallenges.id, input.challengeId),
        eq(authChallenges.purpose, input.purpose),
        input.userId ? eq(authChallenges.userId, input.userId) : undefined,
        input.emailNorm ? eq(authChallenges.emailNorm, input.emailNorm) : undefined,
      ))
      .limit(1)
      .for("update");
    if (!row) return { ok: false, reason: "not_found" } as const;
    if (row.consumedAt) return { ok: false, reason: "consumed" } as const;
    if (row.expiresAt.getTime() <= Date.now()) return { ok: false, reason: "expired" } as const;
    if (row.attempts >= OTP_MAX_ATTEMPTS) return { ok: false, reason: "too_many_attempts" } as const;

    const matches = verifyOtpHash(input.code.trim(), row.id, row.codeHmac);
    await tx
      .update(authChallenges)
      .set({
        attempts: row.attempts + 1,
        consumedAt: matches ? new Date() : row.consumedAt,
      })
      .where(eq(authChallenges.id, row.id));

    if (!matches) return { ok: false, reason: "wrong_code" } as const;
    return {
      ok: true,
      challenge: {
        id: row.id,
        purpose: row.purpose as OtpPurpose,
        emailNorm: row.emailNorm,
        userId: row.userId,
        attempts: row.attempts + 1,
        expiresAt: row.expiresAt,
        consumedAt: new Date(),
      },
    } as const;
  });
}

/**
 * Signup ticket validation: the challenge must be consumed, belong to this
 * email, and not yet be attached to a user (attached = account already created).
 */
export async function findConsumedSignupChallenge(challengeId: string, emailNorm: string): Promise<AuthChallengeRow | null> {
  const [row] = await db
    .select()
    .from(authChallenges)
    .where(and(
      eq(authChallenges.id, challengeId),
      eq(authChallenges.emailNorm, emailNorm),
      eq(authChallenges.purpose, "signup"),
    ))
    .limit(1);
  if (!row || !row.consumedAt || row.userId) return null;
  return row;
}

export async function attachChallengeToUser(challengeId: string, userId: string): Promise<void> {
  await db.update(authChallenges).set({ userId }).where(eq(authChallenges.id, challengeId));
}

type AuthChallengeRow = typeof authChallenges.$inferSelect;
