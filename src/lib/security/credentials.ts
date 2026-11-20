import { eq } from "drizzle-orm";
import { db, getReadyDb } from "@/db";
import { users } from "@/db/schema";
import { DEMO_EMAIL, DEMO_PASSWORD } from "@/lib/demo-account";
import { normalizeEmail } from "./identity";
import { consumeRateLimit, RATE_LIMITS } from "./rate-limit";
import { hashIdentifier, signToken, verifyPassword, verifyToken } from "@/lib/crypto";
import { isDemoLoginAllowed } from "@/lib/stripe/mode";
import { recordSecurityEvent } from "./events";
import { shouldRequireLoginTurnstile } from "./login-risk";
import { verifyTurnstile } from "./turnstile";

export class LoginBotCheckError extends Error {
  constructor() { super("login_turnstile_required"); }
}

const DUMMY_HASH = "AAAAAAAAAAAAAAAAAAAAAA==:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==";

export interface CredentialUser {
  id: string;
  email: string;
  name: string | null;
  emailVerifiedAt: Date | null;
  mfaEnabled: boolean;
  isDemo: boolean;
}

export async function authenticateCredentials(
  emailRaw: string,
  password: string,
  meta: { ip?: string; ipHash?: string; userAgentHash?: string; turnstileToken?: string } = {},
): Promise<CredentialUser | null> {
  await getReadyDb();
  const email = normalizeEmail(emailRaw);
  if (!email || password.length < 1 || password.length > 128) return null;

  // Both the page action and the public NextAuth callback enter here.
  if (await shouldRequireLoginTurnstile({ ipHash: meta.ipHash, email })) {
    if (!(await verifyTurnstile(meta.turnstileToken, "login", { ip: meta.ip }))) {
      throw new LoginBotCheckError();
    }
  }

  const checks = await Promise.all([
    consumeRateLimit("login:pair", `${meta.ip ?? "local"}|${email}`, RATE_LIMITS.loginPair),
    consumeRateLimit("login:email", email, RATE_LIMITS.loginEmail),
    consumeRateLimit("login:ip", meta.ip ?? "local", RATE_LIMITS.loginIp),
  ]);
  if (checks.some((result) => !result.allowed)) {
    await recordSecurityEvent({ type: "login.failed", ipHash: meta.ipHash, userAgentHash: meta.userAgentHash, metadata: { reason: "rate_limited" } });
    return null;
  }

  const [row] = await db.select().from(users).where(eq(users.emailNormalized, email)).limit(1);
  if (row?.status === "suspended") return null;
  if (row?.email === DEMO_EMAIL || email === DEMO_EMAIL) {
    if (!isDemoLoginAllowed() || password !== DEMO_PASSWORD) return null;
    await recordSecurityEvent({ type: "login.success", userId: row?.id, ipHash: meta.ipHash, userAgentHash: meta.userAgentHash, metadata: { demo: true } });
    if (!row) return { id: "00000000-0000-4000-8000-000000000001", email: DEMO_EMAIL, name: "Demo Founder", emailVerifiedAt: new Date(), mfaEnabled: false, isDemo: true };
    return { id: row.id, email: row.email, name: row.name, emailVerifiedAt: row.emailVerifiedAt, mfaEnabled: false, isDemo: true };
  }

  const stored = row?.passwordHash ?? DUMMY_HASH;
  const valid = await verifyPassword(password, stored);
  if (!row || !valid) {
    await recordSecurityEvent({ type: "login.failed", ipHash: meta.ipHash, userAgentHash: meta.userAgentHash, metadata: { reason: "invalid_credentials", emailHash: hashIdentifier(`login-risk:${email}`) } });
    return null;
  }
  const user = {
    id: row.id,
    email: row.email,
    name: row.name,
    emailVerifiedAt: row.emailVerifiedAt,
    mfaEnabled: row.mfaEnabled,
    isDemo: false,
  };
  await recordSecurityEvent({ type: "login.success", userId: row.id, ipHash: meta.ipHash, userAgentHash: meta.userAgentHash, metadata: { stage: "password_verified" } });
  return user;
}

export function createPreauthToken(userId: string, ttlMs = 90_000, mfaAt?: Date | null): string {
  return signToken({ userId, purpose: "login-preauthorized", mfaAt: mfaAt?.toISOString() ?? null }, ttlMs);
}

export function verifyPreauthToken(token: string): { userId: string; mfaAt: Date | null } | null {
  const value = verifyToken<{ userId?: string; purpose?: string; mfaAt?: string | null }>(token);
  return value?.purpose === "login-preauthorized" && typeof value.userId === "string"
    ? { userId: value.userId, mfaAt: value.mfaAt ? new Date(value.mfaAt) : null }
    : null;
}


