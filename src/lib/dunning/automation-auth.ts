import { createHash } from "node:crypto";
import { buildDunningEmail, DUNNING_TEMPLATE_VERSION, type DunningAction, type DunningInstruction, type Tone } from "@/lib/email/templates";
import type { ResolvedSenderIdentity } from "@/lib/email/sending-identity";

/**
 * V2.1 automatic-sending authorization.
 *
 * A per-category authorization stores an immutable scope snapshot at grant
 * time. The send engine re-checks the snapshot (fail-closed) immediately
 * before every automatic send: if the current rule or sender identity covers
 * MORE than the snapshot, the authorization is suspended and the event falls
 * back to manual approval. Narrowing the scope never invalidates.
 */

export interface AutoSendSnapshot {
  category: string;
  steps: { offsetDays: number; tone: string }[];
  recipientKinds: string[];
  maxRecipients: number;
  amountBounds: { min: number | null; max: number | null };
  sender: {
    brandName: string;
    replyToEmail: string;
    fromEmail?: string;
    fromName?: string;
    source?: "platform" | "custom_domain" | "mailbox";
    versionHash?: string;
  };
  templateHashes: Record<string, string>;
  templateVersion?: number;
  allowedActions?: DunningAction[];
  instruction?: DunningInstruction | null;
}

export interface AutoSendRuleLike {
  category: string;
  offsetDays: number;
  tone: string;
  recipients: string[] | null;
  minAmountCents: number | null;
  maxAmountCents: number | null;
}

export interface AutoSendOrgLike {
  brandName: string;
  replyToEmail: string;
  resolvedSender?: ResolvedSenderIdentity;
  dunningInstruction?: DunningInstruction | null;
}

function allowedActions(category: string): DunningAction[] {
  if (category === "expired" || category === "hard") return ["update_payment_method", "authenticate"];
  if (category === "invoice_unpaid") return ["pay_invoice"];
  return [];
}

/** Deterministic hash of the canonical rendered template for a tone. */
export function templateHashForTone(tone: Tone, brandName: string, category = "invoice_unpaid", instruction: DunningInstruction | null = null): string {
  const now = new Date("2026-01-02T00:00:00Z");
  const samples = allowedActions(category).flatMap((action) => [null, "https://invoice.stripe.com/i/sample"].flatMap((hostedUrl) =>
    [new Date("2026-01-01T00:00:00Z"), new Date("2026-01-03T00:00:00Z")].map((dueDate) => buildDunningEmail({
    brandName,
    customerName: "Sample Customer",
    invoiceRef: "INVOICE-SAMPLE",
    amountDueCents: 100_00,
    dueDate,
    hostedUrl,
    tone,
    category, action, instruction, now,
    unsubscribeUrl: "https://example.com/unsubscribe",
  }))));
  return createHash("sha256").update(JSON.stringify({ category, tone, instruction, samples })).digest("hex");
}

function hashForTone(tone: string, org: AutoSendOrgLike, category: string): string {
  const t = (["friendly", "firm", "final"] as const).includes(tone as Tone) ? (tone as Tone) : "friendly";
  return templateHashForTone(t, org.brandName, category, org.dunningInstruction ?? null);
}

/** Build the immutable snapshot from the category's enabled rules at grant time. */
export function buildAutoSendSnapshot(
  org: AutoSendOrgLike,
  category: string,
  rules: AutoSendRuleLike[],
): AutoSendSnapshot {
  const steps = rules
    .map((r) => ({ offsetDays: r.offsetDays, tone: r.tone }))
    .sort((a, b) => a.offsetDays - b.offsetDays);
  const mins = rules.map((r) => r.minAmountCents).filter((v): v is number => v !== null);
  const maxs = rules.map((r) => r.maxAmountCents).filter((v): v is number => v !== null);
  const templateHashes: Record<string, string> = {};
  for (const tone of [...new Set(rules.map((r) => r.tone))].sort()) {
    templateHashes[tone] = hashForTone(tone, org, category);
  }
  return {
    category,
    steps,
    recipientKinds: ["billing", "owner", "custom"],
    maxRecipients: 20,
    amountBounds: {
      min: mins.length ? Math.min(...mins) : null,
      max: maxs.length ? Math.max(...maxs) : null,
    },
    sender: {
      brandName: org.brandName,
      replyToEmail: (org.resolvedSender?.replyToEmail ?? org.replyToEmail).toLowerCase(),
      ...(org.resolvedSender
        ? {
            fromEmail: org.resolvedSender.fromEmail,
            fromName: org.resolvedSender.fromName,
            source: org.resolvedSender.source,
            versionHash: org.resolvedSender.versionHash,
          }
        : {}),
    },
    templateHashes,
    templateVersion: DUNNING_TEMPLATE_VERSION,
    allowedActions: allowedActions(category),
    instruction: org.dunningInstruction ?? null,
  };
}

export function snapshotSha256(snapshot: AutoSendSnapshot): string {
  return createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
}

/**
 * True when the current rule stays WITHIN the granted scope. Any widening
 * (new step, earlier offset, higher tone, wider amount bounds, new recipient
 * kind, changed sender identity, changed template) returns false.
 */
export function snapshotCoversRule(
  snapshot: AutoSendSnapshot,
  rule: AutoSendRuleLike,
  org: AutoSendOrgLike,
  action = allowedActions(rule.category)[0],
): boolean {
  if (snapshot.category !== rule.category) return false;
  if (snapshot.templateVersion !== DUNNING_TEMPLATE_VERSION || !action
    || !allowedActions(rule.category).includes(action) || !snapshot.allowedActions?.includes(action)
    || snapshot.instruction !== (org.dunningInstruction ?? null)) return false;
  if (snapshot.sender.brandName !== org.brandName) return false;
  if (snapshot.sender.replyToEmail !== (org.resolvedSender?.replyToEmail ?? org.replyToEmail).toLowerCase()) return false;
  if (snapshot.sender.versionHash && org.resolvedSender?.versionHash !== snapshot.sender.versionHash) return false;
  if (!snapshot.steps.some((s) => s.offsetDays === rule.offsetDays && s.tone === rule.tone)) return false;
  for (const kind of rule.recipients ?? []) {
    if (!snapshot.recipientKinds.includes(kind)) return false;
  }
  if (snapshot.amountBounds.min !== null && rule.minAmountCents !== null && rule.minAmountCents < snapshot.amountBounds.min) return false;
  if (snapshot.amountBounds.min !== null && rule.minAmountCents === null) return false;
  if (snapshot.amountBounds.max !== null && rule.maxAmountCents !== null && rule.maxAmountCents > snapshot.amountBounds.max) return false;
  if (snapshot.amountBounds.max !== null && rule.maxAmountCents === null) return false;
  if (snapshot.templateHashes[rule.tone] !== hashForTone(rule.tone, org, rule.category)) return false;
  return true;
}
