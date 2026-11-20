import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import type { DbExecutor } from '@/db/executor';
import { dunningRules, orgs } from "@/db/schema";
import { hasRuleConditions, type RuleConditions } from "@/lib/dunning/segments";

export interface RuleLike {
  id: string;
  category: string;
  offsetDays: number;
  enabled: boolean;
  minAmountCents?: number | null;
  maxAmountCents?: number | null;
  customerScope?: string | null;
  metadataKey?: string | null;
  metadataValue?: string | null;
}

function conditionsOf(rule: RuleLike): RuleConditions {
  return {
    minAmountCents: rule.minAmountCents ?? null,
    maxAmountCents: rule.maxAmountCents ?? null,
    customerScope: (rule.customerScope ?? "any") as RuleConditions["customerScope"],
    metadataKey: rule.metadataKey ?? null,
    metadataValue: rule.metadataValue ?? null,
  };
}

export function selectRulesToDisable<T extends RuleLike>(rules: T[], capPerCategory: number): T[] {
  if (!Number.isFinite(capPerCategory) || capPerCategory <= 0) return [];
  const byCategory = new Map<string, T[]>();
  for (const rule of rules) {
    const bucket = byCategory.get(rule.category) ?? [];
    bucket.push(rule);
    byCategory.set(rule.category, bucket);
  }
  const disable: T[] = [];
  for (const bucket of byCategory.values()) {
    const sorted = [...bucket].sort((a, b) => a.offsetDays - b.offsetDays || a.id.localeCompare(b.id));
    for (const rule of sorted.slice(capPerCategory)) {
      if (rule.enabled) disable.push(rule);
    }
  }
  return disable;
}

export function selectConditionedRules(rules: RuleLike[]): RuleLike[] {
  return rules.filter((rule) => hasRuleConditions(conditionsOf(rule)));
}

export interface TierRuleLimits {
  maxRulesPerCategory: number;
  ruleConditions: boolean;
}

/**
 * Applies tier limits after a billing sync: over-cap rules are disabled and,
 * when the tier lost segmentation, every conditioned rule is disabled too.
 */
export async function enforceTierRuleLimits(
  ownerUserId: string,
  limits: TierRuleLimits,
  executor: DbExecutor = db,
): Promise<number> {
  const [org] = await executor
    .select({ id: orgs.id })
    .from(orgs)
    .where(eq(orgs.ownerUserId, ownerUserId))
    .limit(1);
  if (!org) return 0;

  const rules = await executor
    .select({
      id: dunningRules.id,
      category: dunningRules.category,
      offsetDays: dunningRules.offsetDays,
      enabled: dunningRules.enabled,
      minAmountCents: dunningRules.minAmountCents,
      maxAmountCents: dunningRules.maxAmountCents,
      customerScope: dunningRules.customerScope,
      metadataKey: dunningRules.metadataKey,
      metadataValue: dunningRules.metadataValue,
    })
    .from(dunningRules)
    .where(eq(dunningRules.orgId, org.id));

  const toDisable = new Map<string, RuleLike>();
  for (const rule of selectRulesToDisable(rules, limits.maxRulesPerCategory)) {
    toDisable.set(rule.id, rule);
  }
  if (!limits.ruleConditions) {
    for (const rule of selectConditionedRules(rules)) {
      if (rule.enabled) toDisable.set(rule.id, rule);
    }
  }
  if (toDisable.size === 0) return 0;

  await executor
    .update(dunningRules)
    .set({ enabled: false })
    .where(and(eq(dunningRules.orgId, org.id), inArray(dunningRules.id, [...toDisable.keys()])));
  return toDisable.size;
}
