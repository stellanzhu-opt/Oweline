import crypto from "node:crypto";
import { OTP } from "otplib";
import QRCode from "qrcode";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { mfaRecoveryCodes, userMfa, users } from "@/db/schema";
import { loginChallenges } from "@/db/schema";
import { decrypt, encrypt, hashToken } from "@/lib/crypto";
import { newOpaqueToken } from "./auth-tokens";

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
    return { ok: true as const, step: verifiedStep };
  }
  return { ok: false as const, reason: "invalid" as const };
}

export async function markMfaStep(userId: string, step: number) {
  await db.update(userMfa).set({ lastUsedStep: step }).where(eq(userMfa.userId, userId));
}

export async function enableMfa(userId: string, code: string) {
  const result = await verifyTotpForUser(userId, code);
  if (!result.ok) return false;
  const recoveryCodes = Array.from({ length: 10 }, () => crypto.randomBytes(5).toString("hex").toUpperCase());
  await db.transaction(async (tx) => {
    await tx.update(userMfa).set({ enabledAt: new Date(), lastUsedStep: result.step }).where(eq(userMfa.userId, userId));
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
    .select()
    .from(loginChallenges)
    .where(eq(loginChallenges.tokenHash, hashToken(token)))
    .limit(1);
  if (!challenge || challenge.expiresAt.getTime() <= Date.now() || challenge.attempts >= 5) return null;
  await db
    .update(loginChallenges)
    .set({ attempts: sql`${loginChallenges.attempts} + 1` })
    .where(eq(loginChallenges.id, challenge.id));
  const totp = await verifyTotpForUser(challenge.userId, code);
  if (totp.ok) {
    await markMfaStep(challenge.userId, totp.step);
    await db.delete(loginChallenges).where(eq(loginChallenges.id, challenge.id));
    return { userId: challenge.userId, mfaAt: new Date() };
  }
  if (await consumeRecoveryCode(challenge.userId, code)) {
    await db.delete(loginChallenges).where(eq(loginChallenges.id, challenge.id));
    return { userId: challenge.userId, mfaAt: new Date() };
  }
  return null;
}
