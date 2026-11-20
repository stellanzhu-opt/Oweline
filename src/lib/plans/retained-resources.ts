import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import type { DbExecutor } from "@/db/executor";
import { resourceEntitlementState } from "@/db/schema";
import { selectResourcesWithinPlan } from "./access-policy";

/** A preference changes ordering, never the tier's capacity or tenant scope. */
export async function selectRetainedResources<T extends { id: string; createdAt: Date | string; isDefault?: boolean | null }>(
  resources: T[], max: number, orgId: string, type: string, executor: DbExecutor = db,
): Promise<T[]> {
  if (max <= 0) return [];
  const preferences = await executor.select({ id: resourceEntitlementState.resourceId })
    .from(resourceEntitlementState).where(and(
      eq(resourceEntitlementState.orgId, orgId),
      eq(resourceEntitlementState.resourceType, type),
      eq(resourceEntitlementState.selectedForRetention, true),
    ));
  return selectResourcesWithinPlan(resources, max, new Set(preferences.map((row) => row.id)));
}
