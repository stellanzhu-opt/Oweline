import { domainToASCII } from "node:url";
import { createHash } from "node:crypto";
import { parse as parseDomain } from "tldts";
import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import {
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
import { getOrgTier } from "@/lib/plans/plan";
import { merchantMailApproval } from "./provider-policy";
import { mailboxProviderApproval } from "./provider-policy";
import { gmailCapabilities } from "./gmail";
import { capabilitiesForTransport, type TransportKind } from "./transport";
import {
  isMailboxReadyForCustomer,
  isMailboxTestable,
} from "./mailbox-readiness";
import { selectRetainedResources } from "@/lib/plans/retained-resources";
import { OCCUPIED_MAILBOX_STATUSES } from "./mailbox-limits";

export type SendingDomainStatus =
  | "not_started"
  | "pending"
  | "partially_verified"
  | "verified"
  | "failed"
  | "partially_failed"
  | "disabled";

export type SenderIdentityComparison = {
  fromEmail: string;
  fromName: string;
  replyToEmail: string;
  source: "platform" | "custom_domain" | "mailbox";
};

export type SenderMode = "inherit" | "platform" | "custom_domain" | "mailbox";

const PUBLIC_MAILBOX_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "yahoo.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "qq.com",
  "foxmail.com",
  "139.com",
  "163.com",
  "126.com",
  "yeah.net",
]);

export function isPublicEmailDomain(domain: string): boolean {
  return PUBLIC_MAILBOX_DOMAINS.has(domain.trim().toLowerCase());
}

export function domainsOverlap(left: string, right: string): boolean {
  const a = left.trim().toLowerCase();
  const b = right.trim().toLowerCase();
  return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}

export function isSenderDomainReady(input: {
  ownershipVerifiedAt: Date | string | null | undefined;
  status: string;
  lastCheckedAt: Date | string | null | undefined;
  lastHealthCheckedAt?: Date | string | null;
  healthStatus?: string | null;
  disabledAt?: Date | string | null;
  releasedAt?: Date | string | null;
  policyApproved: boolean;
  now?: Date;
}): boolean {
  if (
    !input.ownershipVerifiedAt
    || !input.policyApproved
    || input.disabledAt
    || input.releasedAt
    || input.healthStatus !== "fresh"
    || !isVerifiedSendingDomain(input.status)
  ) {
    return false;
  }
  const checkedAt = input.lastHealthCheckedAt ?? input.lastCheckedAt;
  if (!checkedAt) return false;
  const checked = new Date(checkedAt).getTime();
  const now = (input.now ?? new Date()).getTime();
  return Number.isFinite(checked) && now - checked <= 24 * 60 * 60_000;
}

export type ResolvedSenderIdentity = {
  source: "platform" | "custom_domain" | "mailbox";
  transportKind: TransportKind;
  provider: string;
  fromEmail: string;
  fromName: string;
  replyToEmail: string;
  domainId: string | null;
  connectionId: string | null;
  transportConnectionId: string | null;
  providerAccountId: string;
  sendingKeyReference: string | null;
  identityRevision: number;
  credentialVersion: number | null;
  capabilities: {
    deliveryEvents: boolean;
    complaintEvents: boolean;
    sentCopy: boolean;
    readReplies: false;
    idempotencyWindowSeconds?: number;
  };
  versionHash: string;
};

export type ResolveSenderResult =
  | { ok: true; identity: ResolvedSenderIdentity }
  | {
      ok: false;
      reason:
        | "org_not_found"
        | "custom_sender_not_eligible"
        | "sender_domain_missing"
        | "sender_domain_not_ready"
        | "reply_to_not_ready"
        | "connection_not_found"
        | "connection_not_eligible"
        | "policy_blocked"
        | "sending_key_missing"
        | "mailbox_missing"
        | "mailbox_not_ready"
        | "platform_sender_missing";
    };

export function selectSenderSource(input: {
  customAllowed: boolean;
  mailboxAllowed?: boolean;
  overrideMode: SenderMode;
  orgMode: "platform" | "custom_domain" | "mailbox";
}): "platform" | "custom_domain" | "mailbox" | "unavailable" {
  const selected = input.overrideMode === "inherit"
    ? input.orgMode
    : input.overrideMode;
  if (selected === "custom_domain" && !input.customAllowed) return "unavailable";
  if (selected === "mailbox" && !input.mailboxAllowed) return "unavailable";
  return selected;
}

export function extractPlatformFrom(value: string): { email: string; name: string } {
  const raw = value.trim();
  const angle = raw.match(/^(.*?)<([^<>]+)>$/);
  const email = (angle?.[2] ?? raw).trim().toLowerCase();
  if (!/^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(email)) {
    throw new Error("RESEND_FROM is invalid");
  }
  return {
    email,
    name: sanitizeSenderDisplayName(angle?.[1] ?? "Oweline"),
  };
}

export function normalizeSenderDomain(
  raw: string,
): { ok: true; domain: string } | { ok: false; reason: "invalid_domain" } {
  const value = raw.trim().toLowerCase().replace(/\.$/, "");
  if (
    !value
    || value.length > 253
    || value.includes("://")
    || value.includes("@")
    || value.includes("/")
    || value.includes(":")
    || value === "localhost"
    || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(value)
  ) {
    return { ok: false, reason: "invalid_domain" };
  }
  const ascii = domainToASCII(value);
  if (!ascii || ascii.length > 253 || !ascii.includes(".")) {
    return { ok: false, reason: "invalid_domain" };
  }
  const parsed = parseDomain(ascii, { allowPrivateDomains: true });
  if (!parsed.domain || parsed.isIp || parsed.domain === parsed.publicSuffix) {
    return { ok: false, reason: "invalid_domain" };
  }
  if (isPublicEmailDomain(ascii)) {
    return { ok: false, reason: "invalid_domain" };
  }
  const labels = ascii.split(".");
  if (
    labels.some(
      (label) =>
        label.length < 1
        || label.length > 63
        || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label),
    )
  ) {
    return { ok: false, reason: "invalid_domain" };
  }
  return { ok: true, domain: ascii.toLowerCase() };
}

export function normalizeSenderLocalPart(raw: string): string | null {
  const value = raw.trim().toLowerCase();
  if (value.length < 1 || value.length > 64) return null;
  if (!/^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/i.test(value)) return null;
  return value;
}

export function sanitizeSenderDisplayName(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\u007f\r\n]+/g, " ")
    .replace(/["<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

export function buildFromHeader(
  displayName: string,
  localPart: string,
  domain: string,
): string {
  const name = sanitizeSenderDisplayName(displayName);
  const local = normalizeSenderLocalPart(localPart);
  if (!local) throw new Error("Invalid sender local part");
  const normalized = normalizeSenderDomain(domain);
  if (!normalized.ok) throw new Error("Invalid sender domain");
  const email = `${local}@${normalized.domain}`;
  return name ? `"${name}" <${email}>` : email;
}

export function isVerifiedSendingDomain(status: string): boolean {
  return status === "verified";
}

export function senderIdentityChanged(
  previous: SenderIdentityComparison,
  current: SenderIdentityComparison,
): boolean {
  return (
    previous.fromEmail.toLowerCase() !== current.fromEmail.toLowerCase()
    || previous.fromName !== current.fromName
    || previous.replyToEmail.toLowerCase() !== current.replyToEmail.toLowerCase()
    || previous.source !== current.source
  );
}

function senderVersionHash(identity: Omit<ResolvedSenderIdentity, "versionHash">): string {
  return createHash("sha256")
    .update(JSON.stringify(identity))
    .digest("hex");
}

export async function resolveSenderIdentity(
  orgId: string,
  connectionId?: string | null,
  options: {
    mailboxId?: string | null;
    allowUnvalidatedMailbox?: boolean;
  } = {},
): Promise<ResolveSenderResult> {
  const [org] = await db.select().from(orgs).where(eq(orgs.id, orgId)).limit(1);
  if (!org) return { ok: false, reason: "org_not_found" };

  let override: typeof stripeConnectionSenderOverrides.$inferSelect | undefined;
  if (connectionId) {
    const [connection] = await db
      .select({ id: stripeConnections.id, createdAt: stripeConnections.createdAt })
      .from(stripeConnections)
      .where(and(
        eq(stripeConnections.id, connectionId),
        eq(stripeConnections.orgId, orgId),
      ))
      .limit(1);
    if (!connection) return { ok: false, reason: "connection_not_found" };
    [override] = await db
      .select()
      .from(stripeConnectionSenderOverrides)
      .where(and(
        eq(stripeConnectionSenderOverrides.connectionId, connectionId),
        eq(stripeConnectionSenderOverrides.orgId, orgId),
      ))
      .limit(1);
  }

  const tier = (await getOrgTier(orgId)).tier;
  if (connectionId) {
    const activeConnections = await db
      .select({ id: stripeConnections.id, createdAt: stripeConnections.createdAt })
      .from(stripeConnections)
      .where(and(
        eq(stripeConnections.orgId, orgId),
        eq(stripeConnections.status, "active"),
        isNotNull(stripeConnections.stripeAccountId),
      ));
    const allowedConnectionIds = new Set(
      (await selectRetainedResources(activeConnections, tier.maxStripeConnections, orgId, "stripe_connection")).map((connection) => connection.id),
    );
    if (!allowedConnectionIds.has(connectionId)) {
      return { ok: false, reason: "connection_not_eligible" };
    }
  }
  const source = options.mailboxId
    ? (tier.maxMailboxConnections > 0 ? "mailbox" : "unavailable")
    : selectSenderSource({
        customAllowed: tier.customSendingDomain,
        mailboxAllowed: tier.maxMailboxConnections > 0,
        overrideMode: (override?.mode ?? "inherit") as SenderMode,
        orgMode: (
          org.senderIdentityMode === "custom_domain"
            ? "custom_domain"
            : org.senderIdentityMode === "mailbox"
              ? "mailbox"
              : "platform"
        ),
      });
  if (source === "unavailable") {
    return { ok: false, reason: "custom_sender_not_eligible" };
  }

  const addresses = await db
    .select()
    .from(emailReplyAddresses)
    .where(eq(emailReplyAddresses.orgId, orgId));
  const allowedVerifiedReplies = await selectRetainedResources(
    addresses.filter((address) => address.status === "verified"),
    tier.maxReplyToAddresses,
    orgId, "reply_to",
  );
  const overrideReply = override?.replyToAddressId
    ? allowedVerifiedReplies.find((address) => address.id === override?.replyToAddressId)
    : undefined;
  const defaultReply = allowedVerifiedReplies.find((address) => address.isDefault);

  let replyToEmail: string;
  if (tier.id === "starter") {
    const [owner] = await db
      .select({ email: users.emailNormalized, verifiedAt: users.emailVerifiedAt })
      .from(users)
      .where(eq(users.id, org.ownerUserId))
      .limit(1);
    if (!owner?.verifiedAt || !owner.email) return { ok: false, reason: "reply_to_not_ready" };
    replyToEmail = owner.email.toLowerCase();
  } else {
    if (override?.replyToAddressId && overrideReply?.status !== "verified") {
      return { ok: false, reason: "reply_to_not_ready" };
    }
    const selectedReply = overrideReply?.status === "verified"
      ? overrideReply
      : defaultReply?.status === "verified"
        ? defaultReply
        : undefined;
    if (!selectedReply) return { ok: false, reason: "reply_to_not_ready" };
    replyToEmail = selectedReply.emailNorm.toLowerCase();
  }

  let identity: Omit<ResolvedSenderIdentity, "versionHash">;
  if (source === "custom_domain") {
    const approval = await merchantMailApproval();
    if (!approval.ok || !approval.account) {
      return { ok: false, reason: "policy_blocked" };
    }
    const domainId = override?.senderDomainId;
    if (override?.mode === "custom_domain" && !domainId) {
      return { ok: false, reason: "sender_domain_missing" };
    }
    const domains = await db
      .select()
      .from(emailSenderDomains)
      .where(eq(emailSenderDomains.orgId, orgId));
    const activeDomains = await selectRetainedResources(
      domains.filter((domain) => !domain.releasedAt),
      tier.maxSendingDomains,
      orgId, "sending_domain",
    );
    const selectedDomain = domainId
      ? activeDomains.find((domain) => domain.id === domainId)
      : activeDomains.find((domain) => domain.isDefault);
    if (!selectedDomain) return { ok: false, reason: "sender_domain_missing" };
    if (!isSenderDomainReady({
      ownershipVerifiedAt: selectedDomain.ownershipVerifiedAt,
      status: selectedDomain.status,
      lastCheckedAt: selectedDomain.lastCheckedAt,
      lastHealthCheckedAt: selectedDomain.lastHealthCheckedAt,
      healthStatus: selectedDomain.healthStatus,
      disabledAt: selectedDomain.disabledAt,
      releasedAt: selectedDomain.releasedAt,
      policyApproved: approval.ok,
    })) {
      return { ok: false, reason: "sender_domain_not_ready" };
    }
    if (!selectedDomain.sendingKeyEncrypted || !selectedDomain.sendingKeyId) {
      return { ok: false, reason: "sending_key_missing" };
    }
    const localPart = normalizeSenderLocalPart(
      override?.fromLocalPart ?? selectedDomain.fromLocalPart ?? "billing",
    );
    if (!localPart) return { ok: false, reason: "sender_domain_missing" };
    const fromName = sanitizeSenderDisplayName(
      override?.fromName ?? selectedDomain.fromName ?? org.brandName,
    );
    identity = {
      source: "custom_domain",
      transportKind: "managed_esp",
      provider: "resend",
      fromEmail: `${localPart}@${selectedDomain.domain}`,
      fromName,
      replyToEmail,
      domainId: selectedDomain.id,
      connectionId: connectionId ?? null,
      transportConnectionId: null,
      providerAccountId: selectedDomain.providerAccountId ?? approval.account.id,
      sendingKeyReference: selectedDomain.id,
      identityRevision: selectedDomain.identityRevision,
      credentialVersion: null,
      capabilities: {
        deliveryEvents: true,
        complaintEvents: true,
        sentCopy: false,
        readReplies: false,
        idempotencyWindowSeconds: 86_400,
      },
    };
  } else if (source === "mailbox") {
    const mailboxId = options.mailboxId
      ?? (override?.mode === "mailbox"
        ? override.mailboxConnectionId
        : org.defaultMailboxConnectionId);
    if (override?.mode === "mailbox" && !mailboxId) {
      return { ok: false, reason: "mailbox_missing" };
    }
    if (!mailboxId) return { ok: false, reason: "mailbox_missing" };
    const mailboxes = await db.select().from(mailboxConnections)
      .where(eq(mailboxConnections.orgId, orgId));
    const allowedMailboxes = await selectRetainedResources(
      mailboxes
        .filter((mailbox) => OCCUPIED_MAILBOX_STATUSES.includes(mailbox.status as typeof OCCUPIED_MAILBOX_STATUSES[number]))
        .map((mailbox) => ({
          ...mailbox,
          isDefault: mailbox.id === org.defaultMailboxConnectionId,
        })),
      tier.maxMailboxConnections,
      orgId, "mailbox_connection",
    );
    const mailbox = allowedMailboxes.find((candidate) => candidate.id === mailboxId);
    if (!mailbox) return { ok: false, reason: "mailbox_missing" };
    const approval = await mailboxProviderApproval(mailbox.provider);
    if (!approval.ok || !approval.account) {
      return { ok: false, reason: "policy_blocked" };
    }
    const [credential] = mailbox.transportKind === "smtp"
      ? await db.select({ credentialVersion: mailboxSmtpCredentials.credentialVersion })
          .from(mailboxSmtpCredentials)
          .where(eq(mailboxSmtpCredentials.connectionId, mailbox.id))
          .limit(1)
      : await db.select({ credentialVersion: mailboxCredentials.credentialVersion })
          .from(mailboxCredentials)
          .where(eq(mailboxCredentials.connectionId, mailbox.id))
          .limit(1);
    const credentialVersion = credential?.credentialVersion ?? null;
    const readinessInput = {
      status: mailbox.status,
      fromValidatedAt: mailbox.fromValidatedAt,
      healthStatus: mailbox.healthStatus,
      lastHealthCheckedAt: mailbox.lastHealthCheckedAt,
      capabilitiesJson: mailbox.capabilitiesJson,
    };
    const mailboxReady = options.allowUnvalidatedMailbox
      ? isMailboxTestable(readinessInput, credentialVersion)
      : isMailboxReadyForCustomer(readinessInput, credentialVersion);
    if (!mailboxReady) {
      return { ok: false, reason: "mailbox_not_ready" };
    }
    identity = {
      source: "mailbox",
      transportKind: mailbox.transportKind as TransportKind,
      provider: mailbox.provider,
      fromEmail: mailbox.primaryEmail,
      fromName: sanitizeSenderDisplayName(override?.fromName ?? mailbox.fromName ?? org.brandName),
      replyToEmail,
      domainId: null,
      connectionId: connectionId ?? null,
      transportConnectionId: mailbox.id,
      providerAccountId: approval.account.id,
      sendingKeyReference: mailbox.id,
      identityRevision: mailbox.identityRevision,
      credentialVersion,
      capabilities: mailbox.transportKind === "gmail_api"
        ? gmailCapabilities()
        : capabilitiesForTransport(mailbox.transportKind as TransportKind, mailbox.provider),
    };
  } else {
    const approval = await merchantMailApproval();
    if (!approval.ok || !approval.account) {
      return { ok: false, reason: "policy_blocked" };
    }
    const configuredPlatformFrom = process.env.RESEND_FROM?.trim() ?? "";
    const liveResend = process.env.RESEND_MODE === "live" || process.env.NODE_ENV === "production";
    if (liveResend && !configuredPlatformFrom) {
      return { ok: false, reason: "platform_sender_missing" };
    }
    if (liveResend && /onboarding@resend\.dev/i.test(configuredPlatformFrom)) {
      return { ok: false, reason: "platform_sender_missing" };
    }
    const platform = extractPlatformFrom(configuredPlatformFrom || "Oweline <onboarding@resend.dev>");
    identity = {
      source: "platform",
      transportKind: "managed_esp",
      provider: "resend",
      fromEmail: platform.email,
      fromName: sanitizeSenderDisplayName(`${org.brandName} via Oweline`),
      replyToEmail,
      domainId: null,
      connectionId: connectionId ?? null,
      transportConnectionId: null,
      providerAccountId: approval.account.id,
      sendingKeyReference: null,
      identityRevision: 1,
      credentialVersion: null,
      capabilities: {
        deliveryEvents: true,
        complaintEvents: true,
        sentCopy: false,
        readReplies: false,
        idempotencyWindowSeconds: 86_400,
      },
    };
  }

  return { ok: true, identity: { ...identity, versionHash: senderVersionHash(identity) } };
}
