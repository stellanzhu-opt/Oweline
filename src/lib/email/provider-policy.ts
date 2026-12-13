import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { emailProviderAccounts } from "@/db/schema";
import { z } from "zod";
import { liveModeForTransport, TransportSendError, type MailPurpose, type TransportKind } from "./transport";

export const RECEIVABLES_POLICY_BLOCKED = "receivables_policy_blocked";

const receivablesApproval = z.object({
  provider: z.string().min(1),
  purpose: z.literal("commercial_receivables"),
  reference: z.string().trim().min(1),
  reviewedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  revokedAt: z.iso.datetime().nullable().optional(),
});

export function receivablesPurposeApproved(evidence: unknown, provider: string, now = new Date()): boolean {
  const parsed = receivablesApproval.safeParse(evidence);
  if (!parsed.success || parsed.data.provider !== provider || parsed.data.revokedAt) return false;
  const reviewed = new Date(parsed.data.reviewedAt).getTime();
  return reviewed <= now.getTime() && now.getTime() - reviewed <= 90 * 86_400_000
    && new Date(parsed.data.expiresAt).getTime() > now.getTime();
}

const RECEIVABLES_ROLE: Record<TransportKind, string> = {
  managed_esp: "merchant", gmail_api: "mailbox", graph: "mailbox", smtp: "mailbox", byo_esp: "byo_esp",
};

export function supportsReceivablesPurpose(provider: string): boolean {
  // Resend's policy prohibits third-party collection and does not grant exceptions.
  return provider !== "resend" && provider !== "byo_resend";
}

export function accountAllowsReceivables(
  account: Pick<typeof emailProviderAccounts.$inferSelect, "provider" | "role" | "enabled" | "policyStatus" | "reviewedAt" | "receivablesApproval">,
  provider: string,
  transport: TransportKind,
  now = new Date(),
): boolean {
  return supportsReceivablesPurpose(provider) && account.provider === provider
    && account.role === RECEIVABLES_ROLE[transport] && policyReviewFresh(account, now)
    && receivablesPurposeApproved(account.receivablesApproval, provider, now);
}

export async function providerAllowsReceivables(accountId: string, provider: string, transport: TransportKind): Promise<boolean> {
  const [account] = await db.select().from(emailProviderAccounts).where(eq(emailProviderAccounts.id, accountId)).limit(1);
  return Boolean(account && accountAllowsReceivables(account, provider, transport));
}

export async function assertTransportPurpose(
  purpose: MailPurpose | undefined,
  identity: { providerAccountId: string; provider: string; transportKind: TransportKind },
): Promise<void> {
  if (purpose === "test" || purpose === "system") return;
  if (process.env.NODE_ENV !== "production" && !liveModeForTransport(identity.transportKind)) return;
  if (!await providerAllowsReceivables(identity.providerAccountId, identity.provider, identity.transportKind)) {
    throw new TransportSendError("definitely_rejected", RECEIVABLES_POLICY_BLOCKED);
  }
}

export type ProviderPolicyStatus =
  | "policy_pending"
  | "approved"
  | "rejected"
  | "review_expired"
  | "disabled";

export function policyReviewFresh(
  account: { policyStatus: string; reviewedAt: Date | null; enabled: boolean },
  now = new Date(),
): boolean {
  if (!account.enabled || account.policyStatus !== "approved" || !account.reviewedAt) return false;
  const age = now.getTime() - account.reviewedAt.getTime();
  return age >= 0 && age <= 90 * 86_400_000;
}

export function merchantPolicyEnforced(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === "production" || env.RESEND_MODE === "live";
}

export async function getProviderAccount(
  provider: string,
  role: "merchant" | "mailbox" | "byo_esp",
) {
  const [account] = await db
    .select()
    .from(emailProviderAccounts)
    .where(and(
      eq(emailProviderAccounts.provider, provider),
      eq(emailProviderAccounts.role, role),
    ))
    .limit(1);
  return account ?? null;
}

export async function getMerchantProviderAccount(provider = "resend") {
  return getProviderAccount(provider, "merchant");
}

export async function merchantMailApproval(
  provider = "resend",
  env: NodeJS.ProcessEnv = process.env,
) {
  const account = await getMerchantProviderAccount(provider);
  if (!account) {
    return { ok: false as const, reason: "provider_account_missing" as const, account: null };
  }
  if (!merchantPolicyEnforced(env)) {
    return { ok: true as const, reason: "local_override" as const, account };
  }
  if (!policyReviewFresh(account)) {
    return { ok: false as const, reason: "policy_blocked" as const, account };
  }
  return { ok: true as const, reason: "approved" as const, account };
}

export async function mailboxProviderApproval(
  provider = "google",
  env: NodeJS.ProcessEnv = process.env,
) {
  const account = await getProviderAccount(provider, "mailbox");
  if (!account) {
    return { ok: false as const, reason: "provider_account_missing" as const, account: null };
  }
  const providerLive = provider === "google"
    ? env.GMAIL_SEND_MODE === "live"
    : provider === "microsoft"
      ? env.GRAPH_SEND_MODE === "live"
      : provider.startsWith("smtp_")
        ? env.SMTP_SEND_MODE === "live"
        : env.BYO_ESP_SEND_MODE === "live";
  if (env.NODE_ENV !== "production" && !providerLive) {
    return { ok: true as const, reason: "local_override" as const, account };
  }
  if (!policyReviewFresh(account)) {
    return { ok: false as const, reason: "policy_blocked" as const, account };
  }
  return { ok: true as const, reason: "approved" as const, account };
}
