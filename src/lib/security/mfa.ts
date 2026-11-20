import crypto from "node:crypto";
import { OTP } from "otplib";
import QRCode from "qrcode";
import { and, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { mfaRecoveryCodes, userMfa, users } from "@/db/schema";
import { loginChallenges } from "@/db/schema";
import { decrypt, encrypt, hashToken } from "@/lib/crypto";
import { newOpaqueToken } from "./auth-tokens";
import { consumeRateLimit, RATE_LIMITS } from "./rate-limit";

const otp = new OTP({ strategy: "totp" });

export async function createMfaEnrollment(userId: string, email: string) {
  const secret = otp.generateSecret();
  await db
    .insert(userMfa)
    .values({ userId, secretEncrypted: encrypt(secret, `mfa:${userId}`) })
    .onConflictDoUpdate({
      target: userMfa.userId,
      set: { secretEncrypted: encrypt(secret, `mfa:${userId}`), enabledAt: null, lastUsedStep: 0 },
    });
  await db.update(users).set({ mfaEnabled: false }).where(eq(users.id, userId));
  const uri = otp.generateURI({ issuer: "Oweline", label: email, secret });
  return {
    secret,
    uri,
    qrDataUrl: await QRCode.toDataURL(uri, { margin: 1, width: 240 }),
  };
}

export async function getMfaEnrollmentView(userId: string, email: string) {
  const [row] = await db.select().from(userMfa).where(eq(userMfa.userId, userId)).limit(1);
  if (!row || !row.secretEncrypted) return null;
  const secret = decrypt(row.secretEncrypted, `mfa:${userId}`);
  const uri = otp.generateURI({ issuer: "Oweline", label: email, secret });
  return {
    uri,
    qrDataUrl: await QRCode.toDataURL(uri, { margin: 1, width: 240 }),
    enabledAt: row.enabledAt,
  };
}

export async function verifyTotpForUser(userId: string, code: string, minStepExclusive = 0) {
  const limit = await consumeRateLimit("mfa:user", userId, RATE_LIMITS.mfaUser, { failClosed: true });
  if (!limit.allowed) return { ok: false as const, reason: "rate_limited" as const };
  if (!/^\d{6}$/.test(code)) return { ok: false as const, reason: "invalid" as const };
  const [row] = await db.select().from(userMfa).where(eq(userMfa.userId, userId)).limit(1);
  if (!row) return { ok: false as const, reason: "not_configured" as const };
  const secret = decrypt(row.secretEncrypted, `mfa:${userId}`);
  const result = otp.verifySync({
    secret,
    token: code,
    epochTolerance: 30,
    afterTimeStep: Math.max(row.lastUsedStep, minStepExclusive),
  });
  const verifiedStep = (result as { timeStep?: number }).timeStep;
  if (result.valid && typeof verifiedStep === "number") {
    const [consumed] = await db.update(userMfa)
      .set({ lastUsedStep: verifiedStep })
      .where(and(
        eq(userMfa.userId, userId),
        eq(userMfa.secretEncrypted, row.secretEncrypted),
        lt(userMfa.lastUsedStep, verifiedStep),
      ))
      .returning({ userId: userMfa.userId });
    if (consumed) return { ok: true as const, step: verifiedStep };
  }
  return { ok: false as const, reason: "invalid" as const };
}

export async function enableMfa(userId: string, code: string) {
  const result = await verifyTotpForUser(userId, code);
  if (!result.ok) return false;
  const recoveryCodes = Array.from({ length: 10 }, () => crypto.randomBytes(5).toString("hex").toUpperCase());
  await db.transaction(async (tx) => {
    await tx.update(userMfa).set({ enabledAt: new Date() }).where(eq(userMfa.userId, userId));
    await tx.update(users).set({ mfaEnabled: true }).where(eq(users.id, userId));
    await tx.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, userId));
    await tx.insert(mfaRecoveryCodes).values(
      recoveryCodes.map((recoveryCode) => ({
        userId,
        codeHash: hashToken(`mfa-recovery:${userId}:${recoveryCode}`),
      })),
    );
  });
  return recoveryCodes;
}

export async function consumeRecoveryCode(userId: string, code: string) {
  const normalized = code.trim().toUpperCase();
  const [row] = await db
    .update(mfaRecoveryCodes)
    .set({ usedAt: new Date() })
    .where(and(
      eq(mfaRecoveryCodes.userId, userId),
      eq(mfaRecoveryCodes.codeHash, hashToken(`mfa-recovery:${userId}:${normalized}`)),
      isNull(mfaRecoveryCodes.usedAt),
    ))
    .returning({ id: mfaRecoveryCodes.id });
  return !!row;
}

export async function disableMfa(userId: string) {
  await db.transaction(async (tx) => {
    await tx.delete(userMfa).where(eq(userMfa.userId, userId));
    await tx.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, userId));
    await tx.update(users).set({ mfaEnabled: false }).where(eq(users.id, userId));
  });
}

export async function createLoginChallenge(userId: string) {
  const token = newOpaqueToken();
  await db.insert(loginChallenges).values({
    userId,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + 5 * 60_000),
  });
  return token;
}

export async function verifyLoginChallenge(token: string, code: string) {
  const [challenge] = await db
    .update(loginChallenges)
    .set({ attempts: sql`${loginChallenges.attempts} + 1` })
    .where(and(
      eq(loginChallenges.tokenHash, hashToken(token)),
      gt(loginChallenges.expiresAt, new Date()),
      lt(loginChallenges.attempts, 5),
    ))
    .returning();
  if (!challenge) return null;
  const totp = await verifyTotpForUser(challenge.userId, code);
  if (!totp.ok && (totp.reason === "rate_limited" || !(await consumeRecoveryCode(challenge.userId, code)))) return null;
  const [consumed] = await db.delete(loginChallenges).where(eq(loginChallenges.id, challenge.id))
    .returning({ id: loginChallenges.id });
  return consumed ? { userId: challenge.userId, mfaAt: new Date() } : null;
}
