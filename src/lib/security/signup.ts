import { eq } from "drizzle-orm";
import { db } from "@/db";
import {
  accounts,
  emailReplyAddresses,
  legalSets,
  orgs,
  plansBilling,
  stripeConnections,
  trialLedger,
  userConsents,
  userLegalAcceptances,
  users,
} from "@/db/schema";
import { LEGAL_SET_VERSION, currentLegalSetValues, legalDocHashes } from "@/lib/legal/version";
import { ensureDefaultRules } from "@/lib/dunning/rules";
import { newTrialRow } from "@/lib/plans/plan";
import { abuseKeyForEmail } from "@/lib/security/identity";
import { insertReceivablesEvent } from "@/lib/receivables-telemetry";

export const TERMS_VERSION = "2026-10-31";

export interface CreateAccountWorkspaceInput {
  email: string;
  brandName: string;
  invoiceVolumeBracket?: string | null;
  invoicingPlatform?: string | null;
  passwordHash?: string | null;
  displayName?: string | null;
  googleAccount?: {
    providerAccountId: string;
    scope?: string | null;
  };
  attribution?: {
    source: "email_code" | "google";
    referrerDomain?: string | null;
    referrerClass?: string | null;
    country?: string | null;
  };
  legal?: {
    method: "email_signup" | "google_signup";
    locale: "en" | "zh";
    ipHash?: string | null;
    uaHash?: string | null;
  };
}

export interface CreateAccountWorkspaceResult {
  userId: string;
  orgId: string;
  hadPriorTrial: boolean;
}

/**
 * Single tenant-creation path for every supported signup method. Keeping the
 * trial ledger, consent ledger, default rules and initial Stripe placeholder in
 * one service prevents Google signup from drifting away from email signup.
 */
export async function createAccountWorkspace(
  input: CreateAccountWorkspaceInput,
): Promise<CreateAccountWorkspaceResult> {
  const email = input.email.trim().toLowerCase();
  const abuseKey = abuseKeyForEmail(email);
  const [priorAbuse] = await db
    .select({ id: trialLedger.id })
    .from(trialLedger)
    .where(eq(trialLedger.abuseKey, abuseKey))
    .limit(1);
  const [priorEmail] = await db
    .select({ id: trialLedger.id })
    .from(trialLedger)
    .where(eq(trialLedger.emailNormalized, email))
    .limit(1);
  const priorTrial = priorAbuse ?? priorEmail;
  const verifiedAt = new Date();
  let userId = "";
  let orgId = "";

  await db.transaction(async (tx) => {
    const [user] = await tx.insert(users).values({
      email,
      emailNormalized: email,
      name: input.displayName?.trim() || input.brandName,
      passwordHash: input.passwordHash ?? null,
      emailVerifiedAt: verifiedAt,
      signupSource: input.attribution?.source ?? null,
      signupReferrerDomain: input.attribution?.referrerDomain?.slice(0, 255) || null,
      signupCountry: input.attribution?.country?.slice(0, 8) || null,
    }).returning({ id: users.id });

    const [org] = await tx.insert(orgs).values({
      ownerUserId: user.id,
      name: input.brandName,
      brandName: input.brandName,
      replyToEmail: email,
      replyToVerifiedAt: verifiedAt,
      invoiceVolumeBracket: input.invoiceVolumeBracket || null,
      invoicingPlatform: input.invoicingPlatform || null,
      sendingStatus: "active",
    }).returning({ id: orgs.id });

    await tx.insert(emailReplyAddresses).values({
      orgId: org.id,
      email,
      emailNorm: email,
      status: "verified",
      verifiedAt,
      isDefault: true,
      createdBy: user.id,
    }).onConflictDoNothing();

    await tx.insert(plansBilling).values({
      userId: user.id,
      ...(priorTrial ? { plan: "read_only", status: "read_only" as const } : newTrialRow()),
    });
    await tx.insert(stripeConnections).values({ orgId: org.id, status: "disconnected" });

    if (priorTrial) {
      await tx.update(trialLedger)
        .set({ userId: user.id, orgId: org.id, abuseKey })
        .where(eq(trialLedger.id, priorTrial.id));
    } else {
      await tx.insert(trialLedger).values({
        userId: user.id,
        orgId: org.id,
        emailNormalized: email,
        abuseKey,
      });
      await insertReceivablesEvent(tx, { event: "trial_started", orgId: org.id, dedupeKey: "first" });
    }

    await tx.insert(userConsents).values([
      { userId: user.id, document: "terms", version: TERMS_VERSION },
      { userId: user.id, document: "privacy", version: TERMS_VERSION },
    ]);
    if (input.legal) {
      const now = new Date();
      await tx.insert(legalSets).values(currentLegalSetValues()).onConflictDoNothing();
      await tx.insert(userLegalAcceptances).values({
        userId: user.id,
        legalSetVersion: LEGAL_SET_VERSION,
        termsAcceptedAt: now,
        privacyAcknowledgedAt: now,
        method: input.legal.method,
        locale: input.legal.locale,
        docHashes: legalDocHashes(),
        ipHash: input.legal.ipHash ?? null,
        uaHash: input.legal.uaHash ?? null,
      }).onConflictDoNothing();
    }

    if (input.googleAccount) {
      await tx.insert(accounts).values({
        userId: user.id,
        type: "oidc",
        provider: "google",
        providerAccountId: input.googleAccount.providerAccountId,
        scope: input.googleAccount.scope ?? "openid email profile",
      });
    }

    userId = user.id;
    orgId = org.id;
  });

  await ensureDefaultRules(orgId);
  return { userId, orgId, hadPriorTrial: Boolean(priorTrial) };
}
