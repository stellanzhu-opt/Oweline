import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { resolveTxt } from "node:dns/promises";
import { parse as parseDomain } from "tldts";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  automationAuthorizations,
  emailDomainOwnershipChallenges,
  emailIdentityChallenges,
  emailReplyAddresses,
  emailSenderDomains,
  mailboxConnections,
  mailboxCredentials,
  mailboxSmtpCredentials,
  orgs,
  stripeConnectionSenderOverrides,
  stripeConnections,
  users,
} from "@/db/schema";
import { encrypt, hashIdentifier } from "@/lib/crypto";
import { consumeAuthMailBudget } from "@/lib/email/auth-mail";
import { sendSystemEmail } from "@/lib/email/system-mail";
import {
  isVerifiedSendingDomain,
  domainsOverlap,
  isSenderDomainReady,
  normalizeSenderDomain,
  normalizeSenderLocalPart,
  sanitizeSenderDisplayName,
  type SenderMode,
} from "@/lib/email/sending-identity";
import { getOrgTier } from "@/lib/plans/plan";
import { normalizeEmail } from "@/lib/security/identity";
import { RATE_LIMITS, consumeRateLimit } from "@/lib/security/rate-limit";
import { getEmailDomainProvider, type EmailDomainResult } from "./domain-provider";
import { getMerchantProviderAccount, mailboxProviderApproval, merchantMailApproval } from "./provider-policy";
import { isMailboxReadyForCustomer } from "./mailbox-readiness";
import { selectRetainedResources } from "@/lib/plans/retained-resources";
import { OCCUPIED_MAILBOX_STATUSES } from "./mailbox-limits";

export const REPLY_CODE_TTL_MS = 10 * 60_000;
export const REPLY_CODE_MAX_ATTEMPTS = 5;
export const REPLY_CODE_COOLDOWN_MS = 60_000;

export type IdentityServiceFailure =
  | "org_not_found"
  | "domain_invalid"
  | "domain_limit"
  | "domain_duplicate"
  | "domain_overlap"
  | "domain_claimed"
  | "domain_reservation_expired"
  | "policy_blocked"
  | "domain_provider_unavailable"
  | "domain_verified_required"
  | "domain_delete_referenced"
  | "domain_replace_default"
  | "reply_invalid"
  | "reply_limit"
  | "reply_owner_only"
  | "reply_duplicate"
  | "reply_cooldown"
  | "reply_rate_limited"
  | "reply_mail_budget"
  | "reply_mail_failed"
  | "reply_code_invalid"
  | "reply_default_required"
  | "connection_not_found"
  | "sender_not_allowed"
  | "from_invalid"
  | "reply_verified_required";

export const DOMAIN_RESERVATION_TTL_MS = 7 * 86_400_000;

function hmacForReply(orgId: string, emailNorm: string, code: string): string {
  return hashIdentifier(`reply-to:${orgId}:${emailNorm}:${code}`);
}

function safeCodeEqual(left: string, right: string): boolean {
  return left.length === right.length && timingSafeEqual(Buffer.from(left), Buffer.from(right));
}

async function suspendAutomationAuthorizations(orgId: string, reason: string) {
  await db.update(automationAuthorizations).set({
    status: "suspended",
    suspendReason: reason,
    revokedAt: new Date(),
  }).where(and(
    eq(automationAuthorizations.orgId, orgId),
    eq(automationAuthorizations.status, "active"),
  ));
}

function persistableDomain(result: EmailDomainResult) {
  const normalized = normalizeSenderDomain(result.name);
  return {
    providerDomainId: result.id,
    domain: normalized.ok ? normalized.domain : result.name.toLowerCase(),
    status: result.status,
    providerState: result.status,
    healthStatus: result.status === "verified" ? "fresh" : "unknown",
    region: result.region,
    dnsRecords: result.records,
    lastCheckedAt: new Date(),
    lastHealthCheckedAt: result.status === "verified" ? new Date() : null,
    verifiedAt: isVerifiedSendingDomain(result.status) ? new Date() : null,
    lastError: null,
    updatedAt: new Date(),
  };
}

function domainAad(orgId: string, domainId: string) {
  return `${orgId}:sending-domain:${domainId}`;
}

export async function verifyDomainOwnership(input: {
  orgId: string;
  domainId: string;
  env?: NodeJS.ProcessEnv;
}): Promise<{ ok: true } | { ok: false; reason: IdentityServiceFailure }> {
  let [challenge] = await db.select().from(emailDomainOwnershipChallenges)
    .where(and(
      eq(emailDomainOwnershipChallenges.orgId, input.orgId),
      eq(emailDomainOwnershipChallenges.domainId, input.domainId),
      isNull(emailDomainOwnershipChallenges.consumedAt),
    ))
    .orderBy(sql`${emailDomainOwnershipChallenges.createdAt} desc`)
    .limit(1);
  if (!challenge) {
    const [domain] = await db.select().from(emailSenderDomains).where(and(
      eq(emailSenderDomains.id, input.domainId),
      eq(emailSenderDomains.orgId, input.orgId),
      isNull(emailSenderDomains.releasedAt),
    )).limit(1);
    if (!domain) return { ok: false, reason: "domain_invalid" };
    const [created] = await db.insert(emailDomainOwnershipChallenges).values({
      orgId: input.orgId,
      domainId: domain.id,
      recordName: `_oweline-verify.${domain.domain}`,
      recordValue: `oweline-${randomBytes(24).toString("base64url")}`,
      expiresAt: new Date(Date.now() + DOMAIN_RESERVATION_TTL_MS),
    }).returning();
    challenge = created;
    return { ok: false, reason: "domain_verified_required" };
  }
  if (challenge.expiresAt.getTime() <= Date.now()) return { ok: false, reason: "domain_reservation_expired" };

  let verified = false;
  const env = input.env ?? process.env;
  if (env.NODE_ENV !== "production" && env.RESEND_MODE !== "live") {
    verified = true;
  } else {
    try {
      const values = await resolveTxt(challenge.recordName);
      verified = values.some((parts) => parts.join("") === challenge.recordValue);
    } catch {
      verified = false;
    }
  }
  if (!verified) return { ok: false, reason: "domain_verified_required" };
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(emailDomainOwnershipChallenges).set({
      status: "verified",
      verifiedAt: now,
      consumedAt: now,
    }).where(eq(emailDomainOwnershipChallenges.id, challenge.id));
    await tx.update(emailSenderDomains).set({
      ownershipStatus: "verified",
      ownershipVerifiedAt: now,
      updatedAt: now,
    }).where(and(
      eq(emailSenderDomains.id, input.domainId),
      eq(emailSenderDomains.orgId, input.orgId),
    ));
  });
  return { ok: true };
}

async function ensureDomainSendingKey(input: {
  orgId: string;
  domainId: string;
}): Promise<{ ok: true } | { ok: false; reason: IdentityServiceFailure }> {
  const [domain] = await db.select().from(emailSenderDomains).where(and(
    eq(emailSenderDomains.id, input.domainId),
    eq(emailSenderDomains.orgId, input.orgId),
  )).limit(1);
  if (!domain?.providerDomainId) return { ok: false, reason: "domain_invalid" };
  if (domain.sendingKeyEncrypted && domain.sendingKeyId) return { ok: true };
  try {
    const key = await getEmailDomainProvider().createSendingKey(domain.providerDomainId, domain.domain);
    await db.update(emailSenderDomains).set({
      sendingKeyEncrypted: encrypt(key.token, domainAad(input.orgId, domain.id)),
      sendingKeyId: key.keyId,
      updatedAt: new Date(),
    }).where(eq(emailSenderDomains.id, domain.id));
    return { ok: true };
  } catch {
    return { ok: false, reason: "domain_provider_unavailable" };
  }
}

export async function createSendingDomain(input: {
  orgId: string;
  userId: string;
  rawDomain: string;
}): Promise<{ ok: true; id: string } | { ok: false; reason: IdentityServiceFailure }> {
  const tier = (await getOrgTier(input.orgId)).tier;
  if (!tier.customSendingDomain) return { ok: false, reason: "sender_not_allowed" };
  const normalized = normalizeSenderDomain(input.rawDomain);
  if (!normalized.ok) return { ok: false, reason: "domain_invalid" };
  const providerAccount = await getMerchantProviderAccount();
  if (!providerAccount) return { ok: false, reason: "domain_provider_unavailable" };
  const overlaps = await db
    .select({ id: emailSenderDomains.id, orgId: emailSenderDomains.orgId, domain: emailSenderDomains.domain })
    .from(emailSenderDomains)
    .where(and(
      eq(emailSenderDomains.domain, normalized.domain),
      isNull(emailSenderDomains.releasedAt),
    ));
  if (overlaps.length > 0) {
    return { ok: false, reason: overlaps.some((row) => row.orgId === input.orgId) ? "domain_duplicate" : "domain_claimed" };
  }
  const allDomains = await db.select({
    id: emailSenderDomains.id,
    orgId: emailSenderDomains.orgId,
    domain: emailSenderDomains.domain,
  }).from(emailSenderDomains).where(isNull(emailSenderDomains.releasedAt));
  if (allDomains.some((row) => row.orgId !== input.orgId && domainsOverlap(row.domain, normalized.domain))) {
    return { ok: false, reason: "domain_overlap" };
  }

  const challengeValue = `oweline-${randomBytes(24).toString("base64url")}`;
  let domainId: string;
  try {
    domainId = await db.transaction(async (tx) => {
      const rootDomain = parseDomain(normalized.domain, { allowPrivateDomains: true }).domain
        ?? normalized.domain;
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`domain-quota:${input.orgId}`}))`);
      const existingCount = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(emailSenderDomains)
        .where(and(
          eq(emailSenderDomains.orgId, input.orgId),
          isNull(emailSenderDomains.releasedAt),
          sql`(${emailSenderDomains.reservationExpiresAt} is null or ${emailSenderDomains.reservationExpiresAt} > now())`,
        ));
      if (Number(existingCount[0]?.count ?? 0) >= tier.maxSendingDomains) {
        throw new Error("domain_limit");
      }
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${rootDomain}))`);
      const currentDomains = await tx.select({
        id: emailSenderDomains.id,
        orgId: emailSenderDomains.orgId,
        domain: emailSenderDomains.domain,
      }).from(emailSenderDomains).where(isNull(emailSenderDomains.releasedAt));
      if (currentDomains.some((domain) => domainsOverlap(domain.domain, normalized.domain))) {
        throw new Error("domain_overlap");
      }
      const [row] = await tx.insert(emailSenderDomains).values({
        orgId: input.orgId,
        providerAccountId: providerAccount.id,
        domain: normalized.domain,
        status: "not_started",
        providerState: "reserved",
        healthStatus: "unknown",
        dnsRecords: [],
        fromName: null,
        fromLocalPart: "billing",
        isDefault: false,
        ownershipStatus: "pending",
        reservationExpiresAt: new Date(Date.now() + DOMAIN_RESERVATION_TTL_MS),
        sendingKeyEncrypted: null,
        sendingKeyId: null,
        identityRevision: 1,
        createdBy: input.userId,
      }).returning({ id: emailSenderDomains.id });
      await tx.insert(emailDomainOwnershipChallenges).values({
        orgId: input.orgId,
        domainId: row.id,
        recordName: `_oweline-verify.${normalized.domain}`,
        recordValue: challengeValue,
        expiresAt: new Date(Date.now() + DOMAIN_RESERVATION_TTL_MS),
      });
      return row.id;
    });
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error && error.message === "domain_overlap"
        ? "domain_overlap"
        : error instanceof Error && error.message === "domain_limit"
          ? "domain_limit"
          : "domain_duplicate",
    };
  }

  let created: EmailDomainResult;
  try {
    created = await getEmailDomainProvider().create(normalized.domain);
  } catch {
    await db.delete(emailSenderDomains).where(and(
      eq(emailSenderDomains.id, domainId),
      eq(emailSenderDomains.orgId, input.orgId),
    ));
    return { ok: false, reason: "domain_provider_unavailable" };
  }
  try {
    await db.update(emailSenderDomains).set(persistableDomain(created)).where(and(
      eq(emailSenderDomains.id, domainId),
      eq(emailSenderDomains.orgId, input.orgId),
    ));
    return { ok: true, id: domainId };
  } catch {
    try {
      await getEmailDomainProvider().remove(created.id);
    } catch {
      // The failed local insert remains fail-closed; an orphaned provider domain
      // is safer than pretending the tenant owns it locally.
    }
    await db.delete(emailSenderDomains).where(and(
      eq(emailSenderDomains.id, domainId),
      eq(emailSenderDomains.orgId, input.orgId),
    ));
    return { ok: false, reason: "domain_duplicate" };
  }
}

export async function refreshSendingDomain(input: {
  orgId: string;
  domainId: string;
  verify?: boolean;
}): Promise<{ ok: true } | { ok: false; reason: IdentityServiceFailure }> {
  const [row] = await db.select().from(emailSenderDomains).where(and(
    eq(emailSenderDomains.id, input.domainId),
    eq(emailSenderDomains.orgId, input.orgId),
  )).limit(1);
  if (!row?.providerDomainId) return { ok: false, reason: "domain_invalid" };
  if (
    !row.ownershipVerifiedAt
    && row.reservationExpiresAt
    && row.reservationExpiresAt.getTime() <= Date.now()
  ) {
    await db.update(emailSenderDomains).set({
      ownershipStatus: "expired",
      healthStatus: "stale",
      disabledAt: new Date(),
      releasedAt: new Date(),
      updatedAt: new Date(),
    }).where(eq(emailSenderDomains.id, row.id));
    return { ok: false, reason: "domain_reservation_expired" };
  }
  if (row.ownershipVerifiedAt) {
    const [challenge] = await db.select().from(emailDomainOwnershipChallenges)
      .where(and(
        eq(emailDomainOwnershipChallenges.orgId, input.orgId),
        eq(emailDomainOwnershipChallenges.domainId, row.id),
        eq(emailDomainOwnershipChallenges.status, "verified"),
      ))
      .orderBy(sql`${emailDomainOwnershipChallenges.verifiedAt} desc`)
      .limit(1);
    if (challenge) {
      const env = process.env;
      let ownershipFresh = env.NODE_ENV !== "production" && env.RESEND_MODE !== "live";
      if (!ownershipFresh) {
        try {
          const values = await resolveTxt(challenge.recordName);
          ownershipFresh = values.some((parts) => parts.join("") === challenge.recordValue);
        } catch {
          ownershipFresh = false;
        }
      }
      if (!ownershipFresh) {
        await db.update(emailSenderDomains).set({
          ownershipStatus: "failed",
          ownershipVerifiedAt: null,
          status: "failed",
          healthStatus: "stale",
          lastCheckedAt: new Date(),
          lastError: "ownership_txt_missing",
          updatedAt: new Date(),
        }).where(eq(emailSenderDomains.id, row.id));
        await suspendAutomationAuthorizations(input.orgId, "sender_domain_ownership_lost");
        return { ok: false, reason: "domain_verified_required" };
      }
    }
  }
  try {
    const provider = getEmailDomainProvider();
    const result = input.verify
      ? await provider.verify(row.providerDomainId)
      : await provider.get(row.providerDomainId);
    const updated = persistableDomain(result);
    await db.update(emailSenderDomains).set({
      ...updated,
      healthStatus: result.status === "verified" ? "fresh" : "unknown",
      lastHealthCheckedAt: result.status === "verified" ? new Date() : null,
    }).where(eq(emailSenderDomains.id, row.id));
    if (row.ownershipVerifiedAt && isVerifiedSendingDomain(result.status)) {
      await ensureDomainSendingKey({ orgId: input.orgId, domainId: row.id });
    }
    return { ok: true };
  } catch {
    await db.update(emailSenderDomains).set({
      status: "failed",
      lastError: "provider_status_unavailable",
      lastCheckedAt: new Date(),
      updatedAt: new Date(),
    }).where(eq(emailSenderDomains.id, row.id));
    return { ok: false, reason: "domain_provider_unavailable" };
  }
}

export async function refreshPendingSendingDomains(): Promise<number> {
  const rows = await db.select({
    orgId: emailSenderDomains.orgId,
    id: emailSenderDomains.id,
    status: emailSenderDomains.status,
    disabledAt: emailSenderDomains.disabledAt,
  }).from(emailSenderDomains);
  let refreshed = 0;
  for (const row of rows) {
    if (row.status === "disabled" || row.disabledAt) continue;
    const result = await refreshSendingDomain({ orgId: row.orgId, domainId: row.id });
    if (result.ok) {
      refreshed++;
    }
  }
  return refreshed;
}

export async function releaseExpiredDomainReservations(): Promise<number> {
  const rows = await db.select().from(emailSenderDomains).where(and(
    isNull(emailSenderDomains.ownershipVerifiedAt),
    isNull(emailSenderDomains.releasedAt),
    sql`${emailSenderDomains.reservationExpiresAt} is not null`,
    sql`${emailSenderDomains.reservationExpiresAt} < now()`,
  ));
  let released = 0;
  for (const row of rows) {
    try {
      const provider = getEmailDomainProvider();
      if (row.sendingKeyId) {
        await provider.revokeSendingKey(row.sendingKeyId).catch(() => undefined);
      }
      if (row.providerDomainId) {
        await provider.remove(row.providerDomainId).catch(() => undefined);
      }
      await db.update(emailSenderDomains).set({
        status: "disabled",
        ownershipStatus: "expired",
        healthStatus: "stale",
        disabledAt: new Date(),
        releasedAt: new Date(),
        sendingKeyEncrypted: null,
        sendingKeyId: null,
        updatedAt: new Date(),
      }).where(and(
        eq(emailSenderDomains.id, row.id),
        isNull(emailSenderDomains.releasedAt),
      ));
      released++;
    } catch {
      await db.update(emailSenderDomains).set({
        lastError: "reservation_release_failed",
        updatedAt: new Date(),
      }).where(eq(emailSenderDomains.id, row.id));
    }
  }
  return released;
}

export async function setDefaultSendingDomain(input: {
  orgId: string;
  domainId: string;
  fromName: string;
  localPart: string;
}): Promise<{ ok: true } | { ok: false; reason: IdentityServiceFailure }> {
  const tier = (await getOrgTier(input.orgId)).tier;
  if (!tier.customSendingDomain) return { ok: false, reason: "sender_not_allowed" };
  const localPart = normalizeSenderLocalPart(input.localPart);
  if (!localPart) return { ok: false, reason: "from_invalid" };
  const [row] = await db.select().from(emailSenderDomains).where(and(
    eq(emailSenderDomains.id, input.domainId),
    eq(emailSenderDomains.orgId, input.orgId),
  )).limit(1);
  const domains = await db.select().from(emailSenderDomains)
    .where(and(eq(emailSenderDomains.orgId, input.orgId), isNull(emailSenderDomains.releasedAt)));
  const allowedDomainIds = new Set(
    (await selectRetainedResources(domains, tier.maxSendingDomains, input.orgId, "sending_domain")).map((domain) => domain.id),
  );
  if (!row || !allowedDomainIds.has(row.id)) return { ok: false, reason: "domain_limit" };
  const approval = await merchantMailApproval();
  if (
    !isSenderDomainReady({
      ownershipVerifiedAt: row.ownershipVerifiedAt,
      status: row.status,
      lastCheckedAt: row.lastCheckedAt,
      lastHealthCheckedAt: row.lastHealthCheckedAt,
      healthStatus: row.healthStatus,
      disabledAt: row.disabledAt,
      releasedAt: row.releasedAt,
      policyApproved: approval.ok,
    })
  ) {
    return { ok: false, reason: "domain_verified_required" };
  }
  if (row.isDefault) {
    const [org] = await db.select({ senderIdentityMode: orgs.senderIdentityMode })
      .from(orgs)
      .where(eq(orgs.id, input.orgId))
      .limit(1);
    if (org?.senderIdentityMode === "custom_domain") return { ok: true };
  }
  const key = await ensureDomainSendingKey({ orgId: input.orgId, domainId: row.id });
  if (!key.ok) return key;
  await db.transaction(async (tx) => {
    await tx.update(emailSenderDomains).set({ isDefault: false }).where(eq(emailSenderDomains.orgId, input.orgId));
    await tx.update(emailSenderDomains).set({
      isDefault: true,
      fromName: sanitizeSenderDisplayName(input.fromName) || null,
      fromLocalPart: localPart,
      identityRevision: sql`${emailSenderDomains.identityRevision} + 1`,
      updatedAt: new Date(),
    }).where(and(eq(emailSenderDomains.id, row.id), eq(emailSenderDomains.orgId, input.orgId)));
    await tx.update(orgs).set({ senderIdentityMode: "custom_domain" }).where(eq(orgs.id, input.orgId));
  });
  await suspendAutomationAuthorizations(input.orgId, "sender_identity_changed");
  return { ok: true };
}

export async function setOrganizationSenderMode(input: {
  orgId: string;
  mode: "platform" | "custom_domain";
}): Promise<{ ok: true } | { ok: false; reason: IdentityServiceFailure }> {
  const tier = (await getOrgTier(input.orgId)).tier;
  if (input.mode === "custom_domain" && !tier.customSendingDomain) {
    return { ok: false, reason: "sender_not_allowed" };
  }
  if (input.mode === "custom_domain") {
    const [defaultDomain] = await db.select().from(emailSenderDomains).where(and(
      eq(emailSenderDomains.orgId, input.orgId),
      eq(emailSenderDomains.isDefault, true),
    )).limit(1);
    const approval = await merchantMailApproval();
    if (
      !defaultDomain
      || !isSenderDomainReady({
        ownershipVerifiedAt: defaultDomain.ownershipVerifiedAt,
        status: defaultDomain.status,
        lastCheckedAt: defaultDomain.lastCheckedAt,
        lastHealthCheckedAt: defaultDomain.lastHealthCheckedAt,
        healthStatus: defaultDomain.healthStatus,
        disabledAt: defaultDomain.disabledAt,
        releasedAt: defaultDomain.releasedAt,
        policyApproved: approval.ok,
      })
    ) {
      return { ok: false, reason: "domain_verified_required" };
    }
    const key = await ensureDomainSendingKey({ orgId: input.orgId, domainId: defaultDomain.id });
    if (!key.ok) return key;
  }
  await db.update(orgs).set({ senderIdentityMode: input.mode }).where(eq(orgs.id, input.orgId));
  await suspendAutomationAuthorizations(input.orgId, "sender_identity_changed");
  return { ok: true };
}

export async function removeSendingDomain(input: {
  orgId: string;
  domainId: string;
}): Promise<{ ok: true } | { ok: false; reason: IdentityServiceFailure }> {
  const [row] = await db.select().from(emailSenderDomains).where(and(
    eq(emailSenderDomains.id, input.domainId),
    eq(emailSenderDomains.orgId, input.orgId),
  )).limit(1);
  if (!row) return { ok: false, reason: "domain_invalid" };
  if (row.isDefault) return { ok: false, reason: "domain_replace_default" };
  const [override] = await db
    .select({ connectionId: stripeConnectionSenderOverrides.connectionId })
    .from(stripeConnectionSenderOverrides)
    .where(eq(stripeConnectionSenderOverrides.senderDomainId, row.id))
    .limit(1);
  if (override) return { ok: false, reason: "domain_delete_referenced" };
  if (row.providerDomainId) {
    try {
      if (row.sendingKeyId) {
        await getEmailDomainProvider().revokeSendingKey(row.sendingKeyId);
      }
      await getEmailDomainProvider().remove(row.providerDomainId);
    } catch {
      return { ok: false, reason: "domain_provider_unavailable" };
    }
  }
  await db.update(emailSenderDomains).set({
    status: "disabled",
    ownershipStatus: "deleted",
    healthStatus: "stale",
    disabledAt: new Date(),
    releasedAt: new Date(),
    sendingKeyEncrypted: null,
    sendingKeyId: null,
    isDefault: false,
    updatedAt: new Date(),
  }).where(eq(emailSenderDomains.id, row.id));
  return { ok: true };
}

export async function startReplyVerification(input: {
  orgId: string;
  userId: string;
  rawEmail: string;
  ipHash: string | null;
}): Promise<{ ok: true } | { ok: false; reason: IdentityServiceFailure; retryAfterSeconds?: number }> {
  const emailNorm = normalizeEmail(input.rawEmail);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailNorm) || emailNorm.length > 254) {
    return { ok: false, reason: "reply_invalid" };
  }
  const tier = (await getOrgTier(input.orgId)).tier;
  if (tier.id === "starter" || !tier.customSendingDomain) {
    const [owner] = await db.select({ email: users.emailNormalized }).from(users)
      .where(eq(users.id, input.userId)).limit(1);
    if (!owner || emailNorm !== owner.email) return { ok: false, reason: "reply_owner_only" };
  }
  const rows = await db.select({ id: emailReplyAddresses.id })
    .from(emailReplyAddresses)
    .where(eq(emailReplyAddresses.orgId, input.orgId));
  const [alreadyVerified] = await db.select({ id: emailReplyAddresses.id })
    .from(emailReplyAddresses)
    .where(and(
      eq(emailReplyAddresses.orgId, input.orgId),
      eq(emailReplyAddresses.emailNorm, emailNorm),
      eq(emailReplyAddresses.status, "verified"),
    )).limit(1);
  if (alreadyVerified) return { ok: false, reason: "reply_duplicate" };
  if (rows.length >= tier.maxReplyToAddresses) return { ok: false, reason: "reply_limit" };

  const recent = await db.select({ createdAt: emailIdentityChallenges.createdAt })
    .from(emailIdentityChallenges)
    .where(and(
      eq(emailIdentityChallenges.orgId, input.orgId),
      eq(emailIdentityChallenges.emailNorm, emailNorm),
    ));
  const latest = recent.reduce<Date | null>((max, row) => !max || row.createdAt > max ? row.createdAt : max, null);
  if (latest && Date.now() - latest.getTime() < REPLY_CODE_COOLDOWN_MS) {
    return { ok: false, reason: "reply_cooldown" };
  }
  const emailLimit = await consumeRateLimit("reply-to:email", emailNorm, RATE_LIMITS.replyToEmail);
  if (!emailLimit.allowed) {
    return { ok: false, reason: "reply_rate_limited", retryAfterSeconds: emailLimit.retryAfterSeconds };
  }
  const ipLimit = await consumeRateLimit("reply-to:ip", input.ipHash ?? "unknown", RATE_LIMITS.replyToIp);
  if (!ipLimit.allowed) {
    return { ok: false, reason: "reply_rate_limited", retryAfterSeconds: ipLimit.retryAfterSeconds };
  }
  if (!(await consumeAuthMailBudget())) return { ok: false, reason: "reply_mail_budget" };

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await db.update(emailIdentityChallenges).set({ consumedAt: new Date() }).where(and(
    eq(emailIdentityChallenges.orgId, input.orgId),
    eq(emailIdentityChallenges.emailNorm, emailNorm),
    isNull(emailIdentityChallenges.consumedAt),
  ));
  await db.insert(emailIdentityChallenges).values({
    orgId: input.orgId,
    userId: input.userId,
    emailNorm,
    codeHmac: hmacForReply(input.orgId, emailNorm, code),
    expiresAt: new Date(Date.now() + REPLY_CODE_TTL_MS),
    createdIpHash: input.ipHash,
  });
  try {
    await sendSystemEmail({
      userId: input.userId,
      channel: "auth",
      to: emailNorm,
      subject: "Verify this Reply-To address for Oweline",
      template: "reply-to-verification",
      html: `<p>Your Oweline verification code is <strong>${code}</strong>.</p><p>This code expires in 10 minutes.</p>`,
      text: `Your Oweline verification code is ${code}. It expires in 10 minutes.`,
    });
  } catch {
    return { ok: false, reason: "reply_mail_failed" };
  }
  return { ok: true };
}

export async function verifyReplyAddress(input: {
  orgId: string;
  userId: string;
  rawEmail: string;
  code: string;
}): Promise<{ ok: true } | { ok: false; reason: IdentityServiceFailure }> {
  const emailNorm = normalizeEmail(input.rawEmail);
  const [challenge] = await db.select().from(emailIdentityChallenges)
    .where(and(
      eq(emailIdentityChallenges.orgId, input.orgId),
      eq(emailIdentityChallenges.userId, input.userId),
      eq(emailIdentityChallenges.emailNorm, emailNorm),
      isNull(emailIdentityChallenges.consumedAt),
    ))
    .orderBy(sql`${emailIdentityChallenges.createdAt} desc`)
    .limit(1);
  if (!challenge || challenge.expiresAt.getTime() <= Date.now() || challenge.attempts >= REPLY_CODE_MAX_ATTEMPTS) {
    return { ok: false, reason: "reply_code_invalid" };
  }
  const expected = hmacForReply(input.orgId, emailNorm, input.code.trim());
  if (!safeCodeEqual(expected, challenge.codeHmac)) {
    await db.update(emailIdentityChallenges).set({ attempts: sql`${emailIdentityChallenges.attempts} + 1` })
      .where(eq(emailIdentityChallenges.id, challenge.id));
    return { ok: false, reason: "reply_code_invalid" };
  }

  await db.transaction(async (tx) => {
    await tx.update(emailIdentityChallenges).set({ consumedAt: new Date() })
      .where(eq(emailIdentityChallenges.id, challenge.id));
    const [existingDefault] = await tx.select({ id: emailReplyAddresses.id })
      .from(emailReplyAddresses)
      .where(and(eq(emailReplyAddresses.orgId, input.orgId), eq(emailReplyAddresses.isDefault, true)))
      .limit(1);
    const isDefault = !existingDefault;
    const [address] = await tx.insert(emailReplyAddresses).values({
      orgId: input.orgId,
      email: emailNorm,
      emailNorm,
      status: "verified",
      verifiedAt: new Date(),
      isDefault,
      createdBy: input.userId,
      updatedAt: new Date(),
    }).onConflictDoUpdate({
      target: [emailReplyAddresses.orgId, emailReplyAddresses.emailNorm],
      set: { status: "verified", verifiedAt: new Date(), updatedAt: new Date() },
    }).returning({ id: emailReplyAddresses.id });
    if (isDefault) {
      await tx.update(orgs).set({
        replyToEmail: emailNorm,
        replyToVerifiedAt: new Date(),
      }).where(eq(orgs.id, input.orgId));
    }
    void address;
  });
  return { ok: true };
}

export async function setDefaultReplyAddress(input: {
  orgId: string;
  addressId: string;
}): Promise<{ ok: true } | { ok: false; reason: IdentityServiceFailure }> {
  const tier = (await getOrgTier(input.orgId)).tier;
  if (tier.id === "starter") return { ok: false, reason: "reply_owner_only" };
  const [address] = await db.select().from(emailReplyAddresses).where(and(
    eq(emailReplyAddresses.id, input.addressId),
    eq(emailReplyAddresses.orgId, input.orgId),
    eq(emailReplyAddresses.status, "verified"),
  )).limit(1);
  if (!address) return { ok: false, reason: "reply_verified_required" };
  const verifiedReplies = await db.select().from(emailReplyAddresses).where(and(
    eq(emailReplyAddresses.orgId, input.orgId),
    eq(emailReplyAddresses.status, "verified"),
  ));
  const allowedReplyIds = new Set(
    (await selectRetainedResources(verifiedReplies, tier.maxReplyToAddresses, input.orgId, "reply_to")).map((reply) => reply.id),
  );
  if (!allowedReplyIds.has(address.id)) return { ok: false, reason: "reply_limit" };
  await db.transaction(async (tx) => {
    await tx.update(emailReplyAddresses).set({ isDefault: false }).where(eq(emailReplyAddresses.orgId, input.orgId));
    await tx.update(emailReplyAddresses).set({ isDefault: true, updatedAt: new Date() })
      .where(eq(emailReplyAddresses.id, address.id));
    await tx.update(orgs).set({
      replyToEmail: address.emailNorm,
      replyToVerifiedAt: address.verifiedAt,
    }).where(eq(orgs.id, input.orgId));
  });
  await suspendAutomationAuthorizations(input.orgId, "sender_identity_changed");
  return { ok: true };
}

export async function removeReplyAddress(input: {
  orgId: string;
  addressId: string;
}): Promise<{ ok: true } | { ok: false; reason: IdentityServiceFailure }> {
  const [address] = await db.select().from(emailReplyAddresses).where(and(
    eq(emailReplyAddresses.id, input.addressId),
    eq(emailReplyAddresses.orgId, input.orgId),
  )).limit(1);
  if (!address) return { ok: false, reason: "reply_invalid" };
  if (address.isDefault) return { ok: false, reason: "reply_default_required" };
  const [override] = await db.select({ connectionId: stripeConnectionSenderOverrides.connectionId })
    .from(stripeConnectionSenderOverrides)
    .where(eq(stripeConnectionSenderOverrides.replyToAddressId, address.id))
    .limit(1);
  if (override) return { ok: false, reason: "domain_delete_referenced" };
  await db.delete(emailReplyAddresses).where(eq(emailReplyAddresses.id, address.id));
  return { ok: true };
}

export async function saveConnectionSenderOverride(input: {
  orgId: string;
  connectionId: string;
  mode: SenderMode;
  senderDomainId?: string | null;
  fromName?: string | null;
  fromLocalPart?: string | null;
  replyToAddressId?: string | null;
  mailboxConnectionId?: string | null;
}): Promise<{ ok: true } | { ok: false; reason: IdentityServiceFailure }> {
  const tier = (await getOrgTier(input.orgId)).tier;
  if (input.mode === "custom_domain" && !tier.customSendingDomain) {
    return { ok: false, reason: "sender_not_allowed" };
  }
  if (input.mode === "mailbox" && tier.maxMailboxConnections <= 0) {
    return { ok: false, reason: "sender_not_allowed" };
  }
  const [connection] = await db.select({ id: stripeConnections.id }).from(stripeConnections).where(and(
    eq(stripeConnections.id, input.connectionId),
    eq(stripeConnections.orgId, input.orgId),
  )).limit(1);
  if (!connection) return { ok: false, reason: "connection_not_found" };

  let senderDomainId: string | null = null;
  let mailboxConnectionId: string | null = null;
  if (input.mode === "custom_domain") {
    if (!input.senderDomainId) return { ok: false, reason: "domain_verified_required" };
    const [domain] = await db.select({
      id: emailSenderDomains.id,
      status: emailSenderDomains.status,
      ownershipVerifiedAt: emailSenderDomains.ownershipVerifiedAt,
      lastCheckedAt: emailSenderDomains.lastCheckedAt,
      lastHealthCheckedAt: emailSenderDomains.lastHealthCheckedAt,
      healthStatus: emailSenderDomains.healthStatus,
      disabledAt: emailSenderDomains.disabledAt,
      releasedAt: emailSenderDomains.releasedAt,
    })
      .from(emailSenderDomains)
      .where(and(eq(emailSenderDomains.id, input.senderDomainId), eq(emailSenderDomains.orgId, input.orgId)))
      .limit(1);
    const approval = await merchantMailApproval();
    if (
      !domain
      || !isSenderDomainReady({
        ownershipVerifiedAt: domain.ownershipVerifiedAt,
        status: domain.status,
        lastCheckedAt: domain.lastCheckedAt,
        lastHealthCheckedAt: domain.lastHealthCheckedAt,
        healthStatus: domain.healthStatus,
        disabledAt: domain.disabledAt,
        releasedAt: domain.releasedAt,
        policyApproved: approval.ok,
      })
    ) {
      return { ok: false, reason: "domain_verified_required" };
    }
    const key = await ensureDomainSendingKey({ orgId: input.orgId, domainId: domain.id });
    if (!key.ok) return key;
    senderDomainId = domain.id;
    if (!normalizeSenderLocalPart(input.fromLocalPart ?? "billing")) {
      return { ok: false, reason: "from_invalid" };
    }
  }
  if (input.mode === "mailbox") {
    if (!input.mailboxConnectionId) return { ok: false, reason: "reply_verified_required" };
    const [mailbox] = await db.select().from(mailboxConnections).where(and(
      eq(mailboxConnections.id, input.mailboxConnectionId),
      eq(mailboxConnections.orgId, input.orgId),
    )).limit(1);
    const [credential] = mailbox?.transportKind === "smtp"
      ? await db.select({ version: mailboxSmtpCredentials.credentialVersion })
          .from(mailboxSmtpCredentials)
          .where(eq(mailboxSmtpCredentials.connectionId, mailbox.id))
          .limit(1)
      : mailbox
        ? await db.select({ version: mailboxCredentials.credentialVersion })
            .from(mailboxCredentials)
            .where(eq(mailboxCredentials.connectionId, mailbox.id))
            .limit(1)
        : [];
    if (!mailbox || !isMailboxReadyForCustomer(mailbox, credential?.version)) {
      return { ok: false, reason: "reply_verified_required" };
    }
    const policy = await mailboxProviderApproval(mailbox.provider);
    if (!policy.ok) return { ok: false, reason: "policy_blocked" };
    mailboxConnectionId = mailbox.id;
  }
  let replyToAddressId: string | null = null;
  if (input.replyToAddressId) {
    const [reply] = await db.select({ id: emailReplyAddresses.id })
      .from(emailReplyAddresses)
      .where(and(
        eq(emailReplyAddresses.id, input.replyToAddressId),
        eq(emailReplyAddresses.orgId, input.orgId),
        eq(emailReplyAddresses.status, "verified"),
      )).limit(1);
    if (!reply) return { ok: false, reason: "reply_verified_required" };
    replyToAddressId = reply.id;
  }
  await db.insert(stripeConnectionSenderOverrides).values({
    connectionId: input.connectionId,
    orgId: input.orgId,
    mode: input.mode,
    senderDomainId,
    mailboxConnectionId,
    fromName: input.fromName ? sanitizeSenderDisplayName(input.fromName) : null,
    fromLocalPart: input.fromLocalPart
      ? normalizeSenderLocalPart(input.fromLocalPart)
      : null,
    replyToAddressId,
    updatedAt: new Date(),
  }).onConflictDoUpdate({
    target: stripeConnectionSenderOverrides.connectionId,
    set: {
      mode: input.mode,
      senderDomainId,
      mailboxConnectionId,
      fromName: input.fromName ? sanitizeSenderDisplayName(input.fromName) : null,
      fromLocalPart: input.fromLocalPart ? normalizeSenderLocalPart(input.fromLocalPart) : null,
      replyToAddressId,
      identityRevision: sql`${stripeConnectionSenderOverrides.identityRevision} + 1`,
      updatedAt: new Date(),
    },
  });
  await suspendAutomationAuthorizations(input.orgId, "sender_identity_changed");
  return { ok: true };
}

export async function setDefaultMailboxConnection(input: {
  orgId: string;
  connectionId: string;
}): Promise<{ ok: true } | { ok: false; reason: IdentityServiceFailure }> {
  const tier = (await getOrgTier(input.orgId)).tier;
  if (tier.maxMailboxConnections <= 0) return { ok: false, reason: "sender_not_allowed" };
  const [mailbox] = await db.select().from(mailboxConnections).where(and(
    eq(mailboxConnections.id, input.connectionId),
    eq(mailboxConnections.orgId, input.orgId),
  )).limit(1);
  const occupiedMailboxes = await db.select().from(mailboxConnections)
    .where(and(
      eq(mailboxConnections.orgId, input.orgId),
      inArray(mailboxConnections.status, [...OCCUPIED_MAILBOX_STATUSES]),
    ));
  const orgDefaultBox = await db.select({ defaultMailboxConnectionId: orgs.defaultMailboxConnectionId })
    .from(orgs)
    .where(eq(orgs.id, input.orgId))
    .limit(1);
  const allowedMailboxIds = new Set(
    (await selectRetainedResources(
      occupiedMailboxes.map((candidate) => ({
        ...candidate,
        isDefault: candidate.id === orgDefaultBox[0]?.defaultMailboxConnectionId,
      })),
      tier.maxMailboxConnections,
      input.orgId, "mailbox_connection",
    )).map((candidate) => candidate.id),
  );
  if (!mailbox || !allowedMailboxIds.has(mailbox.id)) {
    return { ok: false, reason: "sender_not_allowed" };
  }
  const [credential] = mailbox?.transportKind === "smtp"
    ? await db.select({ version: mailboxSmtpCredentials.credentialVersion })
        .from(mailboxSmtpCredentials)
        .where(eq(mailboxSmtpCredentials.connectionId, mailbox.id))
        .limit(1)
    : mailbox
      ? await db.select({ version: mailboxCredentials.credentialVersion })
          .from(mailboxCredentials)
          .where(eq(mailboxCredentials.connectionId, mailbox.id))
          .limit(1)
      : [];
  if (!mailbox || !isMailboxReadyForCustomer(mailbox, credential?.version)) {
    return { ok: false, reason: "reply_verified_required" };
  }
  const [org] = await db.select({
    senderIdentityMode: orgs.senderIdentityMode,
    defaultMailboxConnectionId: orgs.defaultMailboxConnectionId,
  }).from(orgs).where(eq(orgs.id, input.orgId)).limit(1);
  if (
    org?.senderIdentityMode === "mailbox"
    && org.defaultMailboxConnectionId === mailbox.id
  ) {
    return { ok: true };
  }
  const policy = await mailboxProviderApproval(mailbox.provider);
  if (!policy.ok) {
    return { ok: false, reason: "policy_blocked" };
  }
  await db.update(orgs).set({
    senderIdentityMode: "mailbox",
    defaultMailboxConnectionId: mailbox.id,
  }).where(eq(orgs.id, input.orgId));
  await suspendAutomationAuthorizations(input.orgId, "sender_identity_changed");
  return { ok: true };
}
