import type { TierId } from "./gating";

export function isProtectedAdminPlan(role: string | null | undefined): boolean {
  return role === "admin";
}

export function canAddStripeConnection(input: {
  activeCount: number;
  maxConnections: number;
  existingAccount: boolean;
}): boolean {
  if (input.existingAccount) return true;
  return Math.max(0, input.activeCount) < Math.max(0, input.maxConnections);
}

export function selectResourcesWithinPlan<
  T extends { id: string; createdAt: Date | string; isDefault?: boolean | null },
>(resources: T[], maxResources: number, retained: ReadonlySet<string> = new Set()): T[] {
  if (!Number.isFinite(maxResources) || maxResources <= 0) return [];
  return [...resources]
    .sort((left, right) => {
      const retentionDelta = Number(retained.has(right.id)) - Number(retained.has(left.id));
      if (retentionDelta !== 0) return retentionDelta;
      const defaultDelta = Number(Boolean(right.isDefault)) - Number(Boolean(left.isDefault));
      if (defaultDelta !== 0) return defaultDelta;
      const timeDelta = new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();
      return timeDelta !== 0 ? timeDelta : left.id.localeCompare(right.id);
    })
    .slice(0, Math.floor(maxResources));
}

/** Return the first paid tier that genuinely increases Stripe capacity. */
export function upgradePlanForConnectionLimit(
  tierId: TierId,
  currentConnectionCount: number,
): "starter" | "growth" | "scale" | null {
  if (tierId === "read_only" || tierId === "demo") return "starter";
  if (tierId === "starter") return currentConnectionCount >= 1 ? "growth" : null;
  if (tierId === "trial" || tierId === "growth") {
    return currentConnectionCount >= 3 ? "scale" : null;
  }
  return null;
}
