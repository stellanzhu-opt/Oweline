import nodemailer from "nodemailer";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  emailReplyAddresses,
  mailboxConnections,
  mailboxSmtpCredentials,
  orgs,
  orgEmailTransportEntitlements,
} from "@/db/schema";
import { decrypt, encrypt } from "@/lib/crypto";
import { getOrgTier } from "@/lib/plans/plan";
import { normalizeEmail } from "@/lib/security/identity";
import { mailboxProviderApproval } from "./provider-policy";
import { withMailboxValidationOrigin } from "./mailbox-readiness";
import { countOccupiedMailboxConnections } from "./mailbox-limits";
import {
  classifySmtpFailure,
  getSmtpPreset,
  resolvePublicSmtpAddresses,
  smtpAddressMatchesPreset,
  type SmtpPreset,
} from "./smtp";
import {
  sanitizeSenderDisplayName,
  type ResolvedSenderIdentity,
} from "./sending-identity";

function smtpSecretAad(orgId: string, connectionId: string, version: number) {
  return `${orgId}:${connectionId}:smtp:${version}`;
}

async function smtpEntitlement(orgId: string, provider: string) {
  const [tier, entitlement] = await Promise.all([
    getOrgTier(orgId),
    db.select().from(orgEmailTransportEntitlements).where(and(
      eq(orgEmailTransportEntitlements.orgId, orgId),
      eq(orgEmailTransportEntitlements.transportKind, "smtp"),
      eq(orgEmailTransportEntitlements.provider, provider),
      eq(orgEmailTransportEntitlements.status, "active"),
    )).limit(1),
  ]);
  if (tier.tier.id !== "growth" && tier.tier.id !== "scale" && tier.tier.id !== "trial") {
    return { ok: false as const, reason: "smtp_plan_required" as const };
  }
  const row = entitlement[0];
  if (!row || (row.validUntil && row.validUntil.getTime() <= Date.now())) {
    return { ok: false as const, reason: "smtp_invite_required" as const };
  }
  return { ok: true as const, tier: tier.tier, entitlement: row };
}

function transportForPreset(
  preset: SmtpPreset,
  address: string,
  auth: { user: string; pass: string },
) {
  const options = {
    host: address,
    port: preset.port,
    secure: preset.tlsMode === "implicit_tls",
    requireTLS: preset.tlsMode === "starttls",
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
    auth,
    tls: {
      servername: preset.host,
      minVersion: "TLSv1.2",
      rejectUnauthorized: true,
    },
  };
  return nodemailer.createTransport(options as unknown as Parameters<typeof nodemailer.createTransport>[0]);
}

export type CreateSmtpConnectionResult =
  | { ok: true; connectionId: string }
  | {
      ok: false;
      reason:
        | "smtp_disabled"
        | "smtp_invalid_preset"
        | "smtp_preset_disabled"
        | "smtp_invalid_email"
        | "smtp_address_mismatch"
        | "smtp_connection_limit"
        | "smtp_policy_blocked"
        | "smtp_plan_required"
        | "smtp_invite_required"
        | "smtp_tls_failed"
        | "smtp_auth_failed"
        | "smtp_connection_failed";
    };

export async function createSmtpConnection(input: {
  orgId: string;
  userId: string;
  presetId: string;
  email: string;
  secret: string;
  fromName?: string;
}): Promise<CreateSmtpConnectionResult> {
  if (process.env.SMTP_SEND_ENABLED !== "true") return { ok: false, reason: "smtp_disabled" };
  const preset = getSmtpPreset(input.presetId);
  if (!preset) return { ok: false, reason: "smtp_invalid_preset" };
  if (!preset.enabled) return { ok: false, reason: "smtp_preset_disabled" };
  const emailNorm = normalizeEmail(input.email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailNorm)) {
    return { ok: false, reason: "smtp_invalid_email" };
  }
  if (!smtpAddressMatchesPreset(preset, emailNorm)) {
    return { ok: false, reason: "smtp_address_mismatch" };
  }
  const entitlement = await smtpEntitlement(input.orgId, preset.policyProvider);
  if (!entitlement.ok) return entitlement;
  const policy = await mailboxProviderApproval(preset.policyProvider);
  if (!policy.ok || !policy.account) return { ok: false, reason: "smtp_policy_blocked" };
  const providerSubject = `${preset.id}:${emailNorm}`;
  const [claimed] = await db.select({
    id: mailboxConnections.id,
    orgId: mailboxConnections.orgId,
  }).from(mailboxConnections).where(and(
    eq(mailboxConnections.provider, preset.policyProvider),
    eq(mailboxConnections.providerSubject, providerSubject),
  )).limit(1);
  if (claimed && claimed.orgId !== input.orgId) {
    return { ok: false, reason: "smtp_connection_failed" };
  }

  const [org] = await db.select().from(orgs).where(eq(orgs.id, input.orgId)).limit(1);
  if (!org) return { ok: false, reason: "smtp_connection_failed" };
  const excludeId = claimed?.orgId === input.orgId ? claimed.id : undefined;
  const [occupiedCount, sameProvider] = await Promise.all([
    countOccupiedMailboxConnections(input.orgId, undefined, excludeId),
    countOccupiedMailboxConnections(input.orgId, preset.policyProvider, excludeId),
  ]);
  if (
    occupiedCount >= entitlement.tier.maxMailboxConnections
    || sameProvider >= entitlement.entitlement.maxConnections
  ) {
    return { ok: false, reason: "smtp_connection_limit" };
  }

  const mockMode = process.env.SMTP_SEND_MODE !== "live" && process.env.NODE_ENV !== "production";
  if (!mockMode) {
    let addresses: string[];
    try {
      addresses = await resolvePublicSmtpAddresses(preset.host);
    } catch {
      return { ok: false, reason: "smtp_connection_failed" };
    }
    const transporter = transportForPreset(preset, addresses[0], {
      user: emailNorm,
      pass: input.secret,
    });
    try {
      await transporter.verify();
    } catch (error) {
      const classification = classifySmtpFailure(error);
      return {
        ok: false,
        reason: classification.code === "smtp_tls_failed"
          ? "smtp_tls_failed"
          : classification.code === "smtp_auth_failed"
            ? "smtp_auth_failed"
            : "smtp_connection_failed",
      };
    } finally {
      transporter.close();
    }
  }

  const now = new Date();
  const credentialHealth = mockMode ? "pending_test" : "credential_valid";
  const credentialValidatedAt = mockMode ? null : now;
  try {
    const connectionId = await db.transaction(async (tx) => {
      const [connection] = await tx.insert(mailboxConnections).values({
        orgId: input.orgId,
        userId: input.userId,
        providerAccountId: policy.account.id,
        provider: preset.policyProvider,
        transportKind: "smtp",
        providerSubject,
        issuer: `preset:${preset.id}`,
        primaryEmail: emailNorm,
        emailNorm,
        fromName: sanitizeSenderDisplayName(input.fromName ?? "") || org.brandName,
        grantedScopes: [],
        status: "pending_validation",
        healthStatus: credentialHealth,
        lastAuthenticatedAt: now,
        lastHealthCheckedAt: now,
        capabilitiesJson: {
          deliveryEvents: false,
          complaintEvents: false,
          sentCopy: false,
          readReplies: false,
        },
        capabilitiesCheckedAt: now,
        updatedAt: now,
      }).onConflictDoUpdate({
        target: [mailboxConnections.provider, mailboxConnections.providerSubject],
        set: {
          userId: input.userId,
          primaryEmail: emailNorm,
          emailNorm,
          fromName: sanitizeSenderDisplayName(input.fromName ?? "") || org.brandName,
          status: "pending_validation",
          healthStatus: credentialHealth,
          lastAuthenticatedAt: now,
          lastHealthCheckedAt: now,
          revokedAt: null,
          lastError: null,
          updatedAt: now,
          identityRevision: sql`${mailboxConnections.identityRevision} + 1`,
        },
      }).returning({ id: mailboxConnections.id });
      const [existingCredential] = await tx.select({
        version: mailboxSmtpCredentials.credentialVersion,
      }).from(mailboxSmtpCredentials)
        .where(eq(mailboxSmtpCredentials.connectionId, connection.id))
        .limit(1);
      const nextVersion = (existingCredential?.version ?? 0) + 1;
      await tx.insert(mailboxSmtpCredentials).values({
        connectionId: connection.id,
        secretEncrypted: encrypt(
          input.secret,
          smtpSecretAad(input.orgId, connection.id, nextVersion),
        ),
        secretLast4: input.secret.slice(-4),
        credentialVersion: nextVersion,
        validatedAt: credentialValidatedAt,
        rotatedAt: now,
      }).onConflictDoUpdate({
        target: mailboxSmtpCredentials.connectionId,
        set: {
          secretEncrypted: encrypt(
            input.secret,
            smtpSecretAad(input.orgId, connection.id, nextVersion),
          ),
          secretLast4: input.secret.slice(-4),
          credentialVersion: nextVersion,
          validatedAt: credentialValidatedAt,
          rotatedAt: now,
        },
      });
      return connection.id;
    });
    return { ok: true, connectionId };
  } catch {
    return { ok: false, reason: "smtp_connection_failed" };
  }
}

export async function sendSmtpMessage(input: {
  orgId: string;
  connectionId: string;
  identity: ResolvedSenderIdentity;
  to: string;
  subject: string;
  html: string;
  text?: string;
  allowUnvalidated?: boolean;
}) {
  if (process.env.SMTP_SEND_ENABLED !== "true") {
    return { ok: false as const, state: "definitely_rejected" as const, code: "smtp_disabled" };
  }
  const [row] = await db.select({
    connection: mailboxConnections,
    credential: mailboxSmtpCredentials,
  }).from(mailboxConnections)
    .innerJoin(
      mailboxSmtpCredentials,
      eq(mailboxSmtpCredentials.connectionId, mailboxConnections.id),
    )
    .where(and(
      eq(mailboxConnections.id, input.connectionId),
      eq(mailboxConnections.orgId, input.orgId),
      eq(mailboxConnections.transportKind, "smtp"),
    ))
    .limit(1);
  if (!row) {
    return { ok: false as const, state: "definitely_rejected" as const, code: "smtp_connection_not_found" };
  }
  if (!["pending_validation", "active"].includes(row.connection.status)) {
    return { ok: false as const, state: "definitely_rejected" as const, code: "smtp_not_active" };
  }
  if (!input.allowUnvalidated && !row.connection.fromValidatedAt) {
    return { ok: false as const, state: "definitely_rejected" as const, code: "smtp_from_unvalidated" };
  }
  if (row.connection.primaryEmail.toLowerCase() !== input.identity.fromEmail.toLowerCase()) {
    return { ok: false as const, state: "definitely_rejected" as const, code: "smtp_from_mismatch" };
  }
  const preset = getSmtpPreset(row.connection.issuer.replace(/^preset:/, ""));
  if (!preset || !preset.enabled) {
    return { ok: false as const, state: "definitely_rejected" as const, code: "smtp_preset_disabled" };
  }
  const entitlement = await smtpEntitlement(input.orgId, preset.policyProvider);
  if (!entitlement.ok) {
    return { ok: false as const, state: "definitely_rejected" as const, code: entitlement.reason };
  }
  const policy = await mailboxProviderApproval(preset.policyProvider);
  if (!policy.ok) {
    return { ok: false as const, state: "definitely_rejected" as const, code: "smtp_policy_blocked" };
  }
  let addresses: string[];
  try {
    addresses = await resolvePublicSmtpAddresses(preset.host);
  } catch {
    return { ok: false as const, state: "definitely_rejected" as const, code: "smtp_unsafe_destination" };
  }
  const secret = decrypt(
    row.credential.secretEncrypted,
    smtpSecretAad(input.orgId, row.connection.id, row.credential.credentialVersion),
  );
  const transporter = transportForPreset(preset, addresses[0], {
    user: row.connection.primaryEmail,
    pass: secret,
  });
  try {
    const info = await transporter.sendMail({
      from: `"${input.identity.fromName.replace(/["\r\n]/g, "")}" <${row.connection.primaryEmail}>`,
      to: input.to,
      replyTo: input.identity.replyToEmail,
      subject: input.subject,
      html: input.html,
      text: input.text,
    });
    if (info.rejected?.length) {
      return { ok: false as const, state: "definitely_rejected" as const, code: "smtp_recipient_rejected" };
    }
    if (!info.accepted?.length) {
      return { ok: false as const, state: "unknown" as const, code: "smtp_result_unknown" };
    }
    const checkedAt = new Date();
    await db.update(mailboxConnections).set({
      status: "active",
      fromValidatedAt: row.connection.fromValidatedAt ?? checkedAt,
      healthStatus: "fresh",
      lastHealthCheckedAt: checkedAt,
      capabilitiesJson: withMailboxValidationOrigin(row.connection.capabilitiesJson, "live"),
      capabilitiesCheckedAt: checkedAt,
      updatedAt: checkedAt,
    }).where(eq(mailboxConnections.id, row.connection.id));
    return {
      ok: true as const,
      providerMessageId: typeof info.messageId === "string" ? info.messageId : null,
    };
  } catch (error) {
    const failure = classifySmtpFailure(error);
    if (failure.code === "smtp_auth_failed" || failure.code === "smtp_tls_failed") {
      await db.update(mailboxConnections).set({
        status: "reauth_required",
        healthStatus: failure.code === "smtp_tls_failed" ? "tls_failed" : "auth_failed",
        lastError: failure.code,
        updatedAt: new Date(),
      }).where(eq(mailboxConnections.id, row.connection.id));
    }
    return { ok: false as const, ...failure };
  } finally {
    transporter.close();
  }
}

export async function disconnectSmtpConnection(input: {
  orgId: string;
  connectionId: string;
}): Promise<{ ok: true } | { ok: false; reason: "not_found" }> {
  const [connection] = await db.select().from(mailboxConnections).where(and(
    eq(mailboxConnections.id, input.connectionId),
    eq(mailboxConnections.orgId, input.orgId),
    eq(mailboxConnections.transportKind, "smtp"),
  )).limit(1);
  if (!connection) return { ok: false, reason: "not_found" };
  await db.transaction(async (tx) => {
    await tx.update(mailboxConnections).set({
      status: "user_disconnected",
      revokedAt: new Date(),
      disconnectedReason: "user_disconnected",
      healthStatus: "disconnected",
      updatedAt: new Date(),
    }).where(eq(mailboxConnections.id, connection.id));
    await tx.delete(mailboxSmtpCredentials)
      .where(eq(mailboxSmtpCredentials.connectionId, connection.id));
  });
  return { ok: true };
}

export async function getVerifiedReplyForTest(orgId: string): Promise<string | null> {
  const [reply] = await db.select({ email: emailReplyAddresses.emailNorm })
    .from(emailReplyAddresses)
    .where(and(
      eq(emailReplyAddresses.orgId, orgId),
      eq(emailReplyAddresses.isDefault, true),
      eq(emailReplyAddresses.status, "verified"),
    ))
    .limit(1);
  return reply?.email ?? null;
}
