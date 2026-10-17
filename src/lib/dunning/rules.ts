import { db } from "@/db";
import { dunningRules } from "@/db/schema";
import type { FailureCategory } from "@/lib/stripe/classify";

export interface RuleTemplate {
  category: FailureCategory;
  offsetDays: number;
  tone: "friendly" | "firm" | "final";
  requireApproval: boolean;
}

/** Default escalation templates per the product spec. */
export const DEFAULT_RULE_TEMPLATES: RuleTemplate[] = [
  { category: "invoice_unpaid", offsetDays: 0, tone: "friendly", requireApproval: true },
  { category: "invoice_unpaid", offsetDays: 7, tone: "friendly", requireApproval: true },
  { category: "invoice_unpaid", offsetDays: 14, tone: "firm", requireApproval: true },
  { category: "invoice_unpaid", offsetDays: 30, tone: "final", requireApproval: true },
  { category: "soft", offsetDays: 0, tone: "friendly", requireApproval: false },
  { category: "soft", offsetDays: 3, tone: "friendly", requireApproval: false },
  { category: "soft", offsetDays: 7, tone: "firm", requireApproval: false },
  { category: "expired", offsetDays: 0, tone: "friendly", requireApproval: false },
  { category: "expired", offsetDays: 3, tone: "friendly", requireApproval: false },
  { category: "expired", offsetDays: 7, tone: "firm", requireApproval: false },
  { category: "hard", offsetDays: 0, tone: "friendly", requireApproval: false },
];

export async function ensureDefaultRules(orgId: string) {
  for (const t of DEFAULT_RULE_TEMPLATES) {
    await db
      .insert(dunningRules)
      .values({ orgId: orgId, category: t.category, offsetDays: t.offsetDays, tone: t.tone, requireApproval: t.requireApproval })
      .onConflictDoNothing();
  }
}
