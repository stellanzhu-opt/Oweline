export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds?: number;
}

/**
 * Minimal in-process limiter for the local/single-instance build. Production
 * deployments must replace the store with Redis or another shared backend.
 */
export function createRateLimiter(maxAttempts = 5, windowMs = 15 * 60_000) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return {
    consume(key: string, now = new Date()): RateLimitDecision {
      const timestamp = now.getTime();
      const current = buckets.get(key);
      if (!current || current.resetAt <= timestamp) {
        buckets.set(key, { count: 1, resetAt: timestamp + windowMs });
        return { allowed: true };
      }
      if (current.count >= maxAttempts) {
        return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((current.resetAt - timestamp) / 1000)) };
      }
      current.count++;
      return { allowed: true };
    },
    reset(key: string) {
      buckets.delete(key);
    },
  };
}

export const authRateLimiter = createRateLimiter();
export const passwordResetRateLimiter = createRateLimiter(3, 60 * 60_000);
export const auditRateLimiter = createRateLimiter(30, 60 * 60_000);
