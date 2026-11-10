import { sql } from "drizzle-orm";
import { db } from "@/db";
import { hashIdentifier } from "@/lib/crypto";
import { rowsOf } from "@/lib/db-result";

export interface RateLimitPolicy {
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

const fallbackBuckets = new Map<string, { count: number; resetAt: number }>();

function memoryConsume(key: string, policy: RateLimitPolicy, now = Date.now()): RateLimitResult {
  const current = fallbackBuckets.get(key);
  if (!current || current.resetAt <= now) {
    fallbackBuckets.set(key, { count: 1, resetAt: now + policy.windowMs });
    return { allowed: true, remaining: policy.limit - 1, retryAfterSeconds: 0 };
  }
  if (current.count >= policy.limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
    };
  }
  current.count++;
  return {
    allowed: true,
    remaining: Math.max(0, policy.limit - current.count),
    retryAfterSeconds: 0,
  };
}

/**
 * E2E runs repeat the same login many times and would otherwise exhaust the
 * production-shaped limiter mid-suite. This switch is deliberately ignored in
 * production, so it cannot be used to weaken a deployed environment.
 */
export function isRateLimitDisabled(
  env: { NODE_ENV?: string; E2E_DISABLE_RATE_LIMIT?: string } = process.env,
): boolean {
  return env.NODE_ENV !== "production" && env.E2E_DISABLE_RATE_LIMIT === "1";
}

/**
 * Shared database-backed limiter. The interface is intentionally Redis-ready
 * so production can replace the adapter without changing auth call sites.
 */
export async function consumeRateLimit(
  namespace: string,
  identifier: string,
  policy: RateLimitPolicy,
  options: { failClosed?: boolean } = {},
): Promise<RateLimitResult> {
  if (isRateLimitDisabled()) {
    return { allowed: true, remaining: policy.limit - 1, retryAfterSeconds: 0 };
  }
  const key = hashIdentifier(`${namespace}:${identifier}`);
  const now = new Date();
  const resetAt = new Date(now.getTime() + policy.windowMs);
  // postgres-js serialises a raw Date inside a \`sql\` template to the local
  // toString() form, which PostgreSQL cannot cast to timestamptz — the insert
  // then fails and a fail-closed caller sees a false "too many requests".
  // Bind ISO-8601 strings, which both postgres-js and PGlite accept.
  const nowIso = now.toISOString();
  const resetIso = resetAt.toISOString();
  try {
    const result = await db.execute(sql`
      insert into rate_limit_buckets ("key", "count", "reset_at")
      values (${key}, 1, ${resetIso})
      on conflict ("key") do update set
        "count" = case
          when rate_limit_buckets."reset_at" <= ${nowIso} then 1
          else rate_limit_buckets."count" + 1
        end,
        "reset_at" = case
          when rate_limit_buckets."reset_at" <= ${nowIso} then ${resetIso}
          else rate_limit_buckets."reset_at"
        end
      returning "count", "reset_at"
    `);
    const row = rowsOf<{ count: number; reset_at: string | Date }>(result)[0];
    if (!row) throw new Error("Rate limit insert returned no row");
    const count = Number(row.count);
    const bucketReset = new Date(row.reset_at).getTime();
    return {
      allowed: count <= policy.limit,
      remaining: Math.max(0, policy.limit - count),
      retryAfterSeconds: count <= policy.limit ? 0 : Math.max(1, Math.ceil((bucketReset - now.getTime()) / 1000)),
    };
  } catch (error) {
    console.error(`[security] rate limiter unavailable for ${namespace}:`, error);
    if (options.failClosed) {
      return { allowed: false, remaining: 0, retryAfterSeconds: 60 };
    }
    return memoryConsume(key, policy);
  }
}

export const RATE_LIMITS = {
  loginIp: { limit: 20, windowMs: 15 * 60_000 },
  loginEmail: { limit: 10, windowMs: 15 * 60_000 },
  loginPair: { limit: 5, windowMs: 15 * 60_000 },
  // Shared carrier-grade NAT exits can front many unrelated users, so a
  // per-IP cap of 3/hour produced false "too many attempts" errors. Email and
  // global buckets still bound abuse.
  signupIp: { limit: 10, windowMs: 60 * 60_000 },
  signupGlobal: { limit: 20, windowMs: 60 * 60_000 },
  signupEmail: { limit: 3, windowMs: 60 * 60_000 },
  loginCodeEmail: { limit: 5, windowMs: 60 * 60_000 },
  loginCodeIp: { limit: 10, windowMs: 60 * 60_000 },
  otpVerifyIp: { limit: 30, windowMs: 60 * 60_000 },
  passwordResetEmail: { limit: 3, windowMs: 60 * 60_000 },
  passwordResetIp: { limit: 10, windowMs: 60 * 60_000 },
  emailVerifyUser: { limit: 5, windowMs: 60 * 60_000 },
  replyToEmail: { limit: 5, windowMs: 60 * 60_000 },
  replyToIp: { limit: 10, windowMs: 60 * 60_000 },
  testSend: { limit: 3, windowMs: 60_000 },
  mfaUser: { limit: 5, windowMs: 15 * 60_000 },
  auditIp: { limit: 10, windowMs: 60 * 60_000 },
  auditGlobal: { limit: 100, windowMs: 60 * 60_000 },
} as const satisfies Record<string, RateLimitPolicy>;

