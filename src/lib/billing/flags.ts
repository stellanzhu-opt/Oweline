/**
 * Kill switches for the self-serve subscription lifecycle.
 *
 * Rollback only stops NEW change requests. Payments that already happened and
 * changes that are already scheduled keep running: a feature flag is not a
 * refund mechanism.
 */

export type BillingFlag =
  | "self_serve_upgrade"
  | "self_serve_downgrade"
  | "self_serve_cycle_change";

const ENV_KEYS: Record<BillingFlag, string> = {
  self_serve_upgrade: "BILLING_SELF_SERVE_UPGRADE",
  self_serve_downgrade: "BILLING_SELF_SERVE_DOWNGRADE",
  self_serve_cycle_change: "BILLING_SELF_SERVE_CYCLE_CHANGE",
};

export type FlagMode = "on" | "off" | "beta";

export function billingFlagMode(
  flag: BillingFlag,
  env: Record<string, string | undefined> = process.env,
): FlagMode {
  // Production changes use support until the provider contract is verified.
  if (env.NODE_ENV === "production") return "off";
  const raw = (env[ENV_KEYS[flag]] ?? "").trim().toLowerCase();
  if (raw === "off" || raw === "false" || raw === "0") return "off";
  if (raw === "beta") return "beta";
  if (raw === "on" || raw === "true" || raw === "1") return "on";
  // Mid-cycle changes have not completed Creem contract verification yet.
  // Default to off so an unset environment can never charge a customer through
  // an unverified upgrade/downgrade/cycle-change path. The UI routes these
  // requests to support until the flags are explicitly enabled.
  return "off";
}

export function billingFlagEnabled(
  flag: BillingFlag,
  env: Record<string, string | undefined> = process.env,
): boolean {
  return billingFlagMode(flag, env) === "on";
}

/** Beta mode only allows the listed users. */
export function billingFlagAllows(
  flag: BillingFlag,
  userId: string,
  env: Record<string, string | undefined> = process.env,
): boolean {
  const mode = billingFlagMode(flag, env);
  if (mode === "on") return true;
  if (mode === "off") return false;
  const allow = (env.BILLING_BETA_USERS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  return allow.includes(userId);
}
