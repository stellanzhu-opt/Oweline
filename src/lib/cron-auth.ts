import { timingSafeEqual } from "node:crypto";

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Production-like runtimes must never expose cron routes just because an
 * operator forgot CRON_SECRET. Local mock development remains zero-config.
 */
export function isProductionLikeRuntime(
  env: { NODE_ENV?: string; STRIPE_MODE?: string } = process.env,
): boolean {
  return env.NODE_ENV === "production" || env.STRIPE_MODE === "live";
}

export function isCronAuthorized(
  authorization: string | null | undefined,
  secret: string | undefined,
  productionLike: boolean,
): boolean {
  if (secret) return safeEqual(authorization ?? "", `Bearer ${secret}`);
  return !productionLike;
}
