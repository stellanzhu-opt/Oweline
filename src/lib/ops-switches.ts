import { isProtectedAdminPlan } from "@/lib/plans/access-policy";

type Env = Record<string, string | undefined>;

function flag(value: string | undefined, fallback: boolean): boolean {
  const raw = value?.trim().toLowerCase();
  if (raw === "true" || raw === "1" || raw === "on") return true;
  if (raw === "false" || raw === "0" || raw === "off") return false;
  return fallback;
}

/**
 * Public Checkout kill switch.
 *
 * Production defaults to off so a missing environment variable can never
 * expose Creem test checkout to ordinary visitors during the review period.
 * Administrators keep a controlled internal path for provider verification.
 */
export function publicCheckoutEnabled(env: Env = process.env): boolean {
  return flag(env.PUBLIC_CHECKOUT_ENABLED, env.NODE_ENV !== "production");
}

/**
 * Internal checkout testers are explicitly listed in the existing
 * BILLING_BETA_USERS allowlist. Administrators stay protected from self-serve
 * billing even when public checkout is disabled.
 */
export function checkoutAllowedForUser(
  user: { id: string; role?: string | null },
  env: Env = process.env,
): boolean {
  if (publicCheckoutEnabled(env)) return true;
  if (isProtectedAdminPlan(user.role)) return false;
  const allow = (env.BILLING_BETA_USERS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  return allow.includes(user.id);
}

/**
 * Business-send kill switch.
 *
 * Production defaults to off because public launch precedes Creem approval,
 * Resend written approval and the final retention/transfer documents. Auth
 * mail uses a separate transport and is intentionally not covered.
 */
export function businessSendEnabled(env: Env = process.env): boolean {
  return flag(env.BUSINESS_SEND_ENABLED, env.NODE_ENV !== "production");
}

export const CHECKOUT_DISABLED = "checkout_disabled" as const;
export const BUSINESS_SENDING_DISABLED = "business_sending_disabled" as const;
