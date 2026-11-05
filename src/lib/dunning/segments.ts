/**
 * Growth-only rule segmentation.
 *
 * A rule without conditions matches every invoice; that keeps every Starter
 * rule (and every default template) behaving exactly as before.
 */

export type CustomerScope = "any" | "new" | "existing";

export interface RuleConditions {
  minAmountCents: number | null;
  maxAmountCents: number | null;
  customerScope: CustomerScope;
  metadataKey: string | null;
  metadataValue: string | null;
}

export interface SegmentInput {
  rule: RuleConditions;
  amountTotalCents: number;
  currency: string;
  isNewCustomer: boolean;
  customerMetadata: Record<string, string> | null | undefined;
}

export function hasRuleConditions(rule: RuleConditions): boolean {
  return rule.minAmountCents !== null
    || rule.maxAmountCents !== null
    || rule.customerScope !== "any"
    || (rule.metadataKey !== null && rule.metadataKey !== "");
}

export function ruleMatchesInvoice(input: SegmentInput): boolean {
  const { rule } = input;

  if (rule.customerScope === "new" && !input.isNewCustomer) return false;
  if (rule.customerScope === "existing" && input.isNewCustomer) return false;

  const hasAmountBound = rule.minAmountCents !== null || rule.maxAmountCents !== null;
  if (hasAmountBound) {
    // Comparing cents across currencies would be wrong, so amount-based rules
    // simply do not apply to non-USD invoices.
    if ((input.currency ?? "usd").toLowerCase() !== "usd") return false;
    if (rule.minAmountCents !== null && input.amountTotalCents < rule.minAmountCents) return false;
    if (rule.maxAmountCents !== null && input.amountTotalCents > rule.maxAmountCents) return false;
  }

  if (rule.metadataKey) {
    const value = input.customerMetadata?.[rule.metadataKey];
    if (rule.metadataValue !== null && rule.metadataValue !== "" && value !== rule.metadataValue) return false;
    if (value === undefined || value === null || value === "") return false;
  }

  return true;
}

/** Validates the shape submitted by the rule form. */
export function validateRuleConditions(input: {
  minAmountCents: number | null;
  maxAmountCents: number | null;
  customerScope: string;
  metadataKey: string | null;
  metadataValue: string | null;
}): { ok: true } | { ok: false; reason: string } {
  if (!["any", "new", "existing"].includes(input.customerScope)) {
    return { ok: false, reason: "invalid_scope" };
  }
  for (const value of [input.minAmountCents, input.maxAmountCents]) {
    if (value !== null && (!Number.isInteger(value) || value < 0)) {
      return { ok: false, reason: "invalid_amount" };
    }
  }
  if (
    input.minAmountCents !== null &&
    input.maxAmountCents !== null &&
    input.minAmountCents > input.maxAmountCents
  ) {
    return { ok: false, reason: "invalid_range" };
  }
  const hasKey = Boolean(input.metadataKey);
  const hasValue = Boolean(input.metadataValue);
  if (hasKey !== hasValue) return { ok: false, reason: "incomplete_metadata" };
  if (hasKey && (input.metadataKey!.length > 128 || input.metadataValue!.length > 256)) {
    return { ok: false, reason: "metadata_too_long" };
  }
  return { ok: true };
}

/** Default, condition-free shape used by Starter rules and legacy rows. */
export const NO_CONDITIONS: RuleConditions = {
  minAmountCents: null,
  maxAmountCents: null,
  customerScope: "any",
  metadataKey: null,
  metadataValue: null,
};
