import crypto from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/db";
import { authTokens } from "@/db/schema";
import { hashToken } from "@/lib/crypto";

export type AuthTokenPurpose = "email_verify" | "password_reset" | "reply_to_verify";

export function newOpaqueToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export async function createAuthToken(
  userId: string,
  purpose: AuthTokenPurpose,
  ttlMs: number,
): Promise<string> {
  const token = newOpaqueToken();
  await db.delete(authTokens).where(and(
    eq(authTokens.userId, userId),
    eq(authTokens.purpose, purpose),
    isNull(authTokens.consumedAt),
  ));
  await db.insert(authTokens).values({
    userId,
    purpose,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + ttlMs),
  });
  return token;
}

export async function consumeAuthToken(
  token: string,
  purpose: AuthTokenPurpose,
): Promise<{ userId: string } | null> {
  if (!token) return null;
  const [row] = await db
    .update(authTokens)
    .set({ consumedAt: new Date() })
    .where(and(
      eq(authTokens.tokenHash, hashToken(token)),
      eq(authTokens.purpose, purpose),
      gt(authTokens.expiresAt, new Date()),
      isNull(authTokens.consumedAt),
    ))
    .returning({ userId: authTokens.userId });
  return row ?? null;
}
