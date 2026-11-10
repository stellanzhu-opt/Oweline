import { billingFlagAllows, type BillingFlag } from "@/lib/billing/flags";
import type { ChangeDirection } from "@/lib/billing/lifecycle";

/**
 * Maps a plan-change direction to the self-serve flag that gates it.
 *
 * Directions that cannot be requested by the customer (`none`, `refund`) have
 * no flag and are always false here; the UI routes them to support and the
 * server action rejects them.
 */
const DIRECTION_FLAG: Record<ChangeDirection, BillingFlag | null> = {
  upgrade: "self_serve_upgrade",
  downgrade: "self_serve_downgrade",
  cycle_change: "self_serve_cycle_change",
  none: null,
  refund: null,
};

export function changeDirectionAllowed(
  direction: ChangeDirection,
  userId: string,
  env: Record<string, string | undefined> = process.env,
): boolean {
  const flag = DIRECTION_FLAG[direction];
  if (!flag) return false;
  return billingFlagAllows(flag, userId, env);
}

/** Directions the current user may self-serve, in a stable order. */
export function allowedChangeDirections(
  userId: string,
  env: Record<string, string | undefined> = process.env,
): ChangeDirection[] {
  const out: ChangeDirection[] = [];
  for (const direction of ["upgrade", "downgrade", "cycle_change"] as const) {
    if (changeDirectionAllowed(direction, userId, env)) out.push(direction);
  }
  return out;
}