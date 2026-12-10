import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { OAuth2Client } from "google-auth-library";
import nodemailer from "nodemailer";
import { db } from "@/db";
import {
  emailReplyAddresses,
  automationAuthorizations,
  mailboxAliases,
  mailboxConnections,
  mailboxCredentials,
  mailboxOauthStates,
  orgs,
} from "@/db/schema";
import { getAppUrl } from "@/lib/app-url";
import { decrypt, encrypt, hashToken } from "@/lib/crypto";
import { getOrgTier } from "@/lib/plans/plan";
import { normalizeEmail } from "@/lib/security/identity";
import {
  GMAIL_CALLBACK_PATH,
  GMAIL_SCOPES,
  buildGmailConsentUrl,
  classifyGmailFailure,
} from "./gmail";
import { mailboxProviderApproval } from "./provider-policy";
import { countOccupiedMailboxConnections } from "./mailbox-limits";
import { withMailboxValidationOrigin } from "./mailbox-readiness";
import type { ResolvedSenderIdentity } from "./sending-identity";

export const GMAIL_OAUTH_STATE_TTL_MS = 10 * 60_000;

async function suspendMailboxAutomation(orgId: string, reason: string) {
  await db.update(automationAuthorizations).set({
    status: "suspended",
    suspendReason: reason,
    revokedAt: new Date(),
  }).where(and(
    eq(automationAuthorizations.orgId, orgId),
    eq(automationAuthorizations.status, "active"),
  ));
}

export type GmailOAuthStart =
  | { ok: true; url: string }
  | { ok: false; reason: "not_configured" | "disabled" | "policy_blocked" | "no_org" };

function gmailConfig(env: NodeJS.ProcessEnv = process.env) {
  const clientId = env.GMAIL_OAUTH_CLIENT_ID?.trim();
  const clientSecret = env.GMAIL_OAUTH_CLIENT_SECRET?.trim();
  const enabled = env.GMAIL_SEND_ENABLED === "true";
  const mode = env.GMAIL_SEND_MODE === "live" || env.NODE_ENV === "production"
    ? "live"
    : "mock";
  return {
    clientId,
    clientSecret,
    enabled,
    mode: mode as "mock" | "live",
    configured: Boolean(enabled && clientId && clientSecret),
  };
}

export function isGmailSendConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return gmailConfig(env).configured;
}

function tokenAad(orgId: string, connectionId: string, version: number) {
  return `${orgId}:${connectionId}:google:${version}`;
}

function verifierAad(orgId: string, userId: string) {
  return `${orgId}:${userId}:gmail-oauth`;
}

export async function startGmailOAuth(input: {
  orgId: string;
  userId: string;
  email: string;
  sessionId: string;
  sessionVersion: number;
  env?: NodeJS.ProcessEnv;
}): Promise<GmailOAuthStart> {
  const env = input.env ?? process.env;
  const config = gmailConfig(env);
  if (!config.configured || !config.clientId) return { ok: false, reason: "not_configured" };
  if (!config.enabled) return { ok: false, reason: "disabled" };
  const policy = await mailboxProviderApproval("google", env);
  if (!policy.ok) return { ok: false, reason: "policy_blocked" };

  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const redirectUri = getAppUrl() + GMAIL_CALLBACK_PATH;
  await db.insert(mailboxOauthStates).values({
    stateHash: hashToken(state),
    orgId: input.orgId,
    userId: input.userId,
    sessionId: input.sessionId,
    sessionVersion: input.sessionVersion,
    provider: "google",
    purpose: "gmail_send",
    codeVerifierEncrypted: encrypt(verifier, verifierAad(input.orgId, input.userId)),
    redirectUri,
    expiresAt: new Date(Date.now() + GMAIL_OAUTH_STATE_TTL_MS),
  });
  return {
    ok: true,
    url: buildGmailConsentUrl({
      clientId: config.clientId,
      redirectUri,
      state,
      codeChallenge: challenge,
      loginHint: input.email,
    }),
  };
}

export type GmailCallbackResult =
  | { ok: true; connectionId: string }
  | {
      ok: false;
      reason:
        | "state_invalid"
        | "oauth_failed"
        | "email_mismatch"
        | "email_unverified"
        | "already_linked"
        | "connection_limit"
        | "not_configured"
        | "policy_blocked";
    };

export async function completeGmailOAuth(input: {
  state: string;
  code: string;
  current: {
    user: { id: string; emailNormalized: string; sessionVersion: number };
    session: { id: string };
  };
  env?: NodeJS.ProcessEnv;
}): Promise<GmailCallbackResult> {
  const env = input.env ?? process.env;
  const config = gmailConfig(env);
  if (!config.configured || !config.clientId || !config.clientSecret) {
    return { ok: false, reason: "not_configured" };
  }
  const policy = await mailboxProviderApproval("google", env);
  if (!policy.ok) return { ok: false, reason: "policy_blocked" };
  const stateHash = hashToken(input.state);
  const [stateRow] = await db.select().from(mailboxOauthStates).where(and(
    eq(mailboxOauthStates.stateHash, stateHash),
    eq(mailboxOauthStates.provider, "google"),
    eq(mailboxOauthStates.purpose, "gmail_send"),
    isNull(mailboxOauthStates.usedAt),
    gt(mailboxOauthStates.expiresAt, new Date()),
  )).limit(1);
  if (
    !stateRow
    || stateRow.userId !== input.current.user.id
    || stateRow.sessionId !== input.current.session.id
    || stateRow.sessionVersion !== input.current.user.sessionVersion
  ) {
    return { ok: false, reason: "state_invalid" };
  }
  const [consumed] = await db.update(mailboxOauthStates).set({ usedAt: new Date() })
    .where(and(
      eq(mailboxOauthStates.id, stateRow.id),
      isNull(mailboxOauthStates.usedAt),
    ))
    .returning({ id: mailboxOauthStates.id });
  if (!consumed) return { ok: false, reason: "state_invalid" };
  const verifier = decrypt(
    stateRow.codeVerifierEncrypted,
    verifierAad(stateRow.orgId, stateRow.userId),
  );
  let tokens;
  let payload;
  try {
    const oauth = new OAuth2Client({
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      redirectUri: stateRow.redirectUri,
    });
    const exchanged = await oauth.getToken({ code: input.code, codeVerifier: verifier, redirect_uri: stateRow.redirectUri });
    tokens = exchanged.tokens;
    if (!tokens.access_token || !tokens.refresh_token || !tokens.id_token) {
      return { ok: false, reason: "oauth_failed" };
    }
    const ticket = await oauth.verifyIdToken({
      idToken: tokens.id_token,
      audience: config.clientId,
    });
    payload = ticket.getPayload();
  } catch {
    return { ok: false, reason: "oauth_failed" };
  }
  if (
    !payload?.sub
    || !payload.email
    || (payload.iss !== "https://accounts.google.com" && payload.iss !== "accounts.google.com")
    || payload.aud !== config.clientId
  ) {
    return { ok: false, reason: "oauth_failed" };
  }
  if (!payload.email_verified) return { ok: false, reason: "email_unverified" };
  const emailNorm = normalizeEmail(payload.email);
  if (emailNorm !== input.current.user.emailNormalized) {
    return { ok: false, reason: "email_mismatch" };
  }

  const [existingSubject] = await db.select().from(mailboxConnections).where(and(
    eq(mailboxConnections.provider, "google"),
    eq(mailboxConnections.providerSubject, payload.sub),
  )).limit(1);
  if (existingSubject && existingSubject.orgId !== stateRow.orgId) {
    return { ok: false, reason: "already_linked" };
  }
  const [existingEmail] = await db.select().from(mailboxConnections).where(and(
    eq(mailboxConnections.orgId, stateRow.orgId),
    eq(mailboxConnections.emailNorm, emailNorm),
  )).limit(1);
  if (existingEmail && existingEmail.providerSubject !== payload.sub) {
    return { ok: false, reason: "already_linked" };
  }
  const tier = (await getOrgTier(stateRow.orgId)).tier;
  if (!existingSubject) {
    if (await countOccupiedMailboxConnections(stateRow.orgId) >= tier.maxMailboxConnections) {
      return { ok: false, reason: "connection_limit" };
    }
  }
  const now = new Date();
  const expiresAt = tokens.expiry_date ? new Date(tokens.expiry_date) : null;
  const scopes = (tokens.scope ?? "").split(/\s+/).filter(Boolean);
  if (!GMAIL_SCOPES.every((scope) => scopes.includes(scope))) {
    return { ok: false, reason: "oauth_failed" };
  }
  let connectionId: string;
  try {
    connectionId = await db.transaction(async (tx) => {
      const [connection] = existingSubject
        ? await tx.update(mailboxConnections).set({
            primaryEmail: emailNorm,
            emailNorm,
            providerAccountId: policy.account.id,
            transportKind: "gmail_api",
            grantedScopes: scopes,
            status: "active",
            healthStatus: "pending_test",
            lastHealthCheckedAt: now,
            fromValidatedAt: null,
            lastAuthenticatedAt: now,
            lastError: null,
            revokedAt: null,
            updatedAt: now,
            identityRevision: sql`${mailboxConnections.identityRevision} + 1`,
          }).where(and(
            eq(mailboxConnections.id, existingSubject.id),
            eq(mailboxConnections.orgId, stateRow.orgId),
          )).returning({ id: mailboxConnections.id })
        : await tx.insert(mailboxConnections).values({
            orgId: stateRow.orgId,
            userId: stateRow.userId,
            providerAccountId: policy.account.id,
            provider: "google",
            transportKind: "gmail_api",
            providerSubject: payload.sub!,
            issuer: payload.iss!,
            primaryEmail: emailNorm,
            emailNorm,
            grantedScopes: scopes,
            status: "active",
            healthStatus: "pending_test",
            lastHealthCheckedAt: now,
            fromValidatedAt: null,
            lastAuthenticatedAt: now,
            updatedAt: now,
          }).onConflictDoUpdate({
            target: [mailboxConnections.orgId, mailboxConnections.emailNorm],
            set: {
              userId: stateRow.userId,
              grantedScopes: scopes,
              status: "active",
              providerAccountId: policy.account.id,
              transportKind: "gmail_api",
              fromValidatedAt: null,
              healthStatus: "pending_test",
              lastAuthenticatedAt: now,
              lastError: null,
              revokedAt: null,
              updatedAt: now,
            },
          }).returning({ id: mailboxConnections.id });
      const credentialVersion =
        (await tx.select({ version: mailboxCredentials.credentialVersion })
          .from(mailboxCredentials)
          .where(eq(mailboxCredentials.connectionId, connection.id))
          .limit(1))[0]?.version ?? 0;
      const nextVersion = credentialVersion + 1;
      await tx.insert(mailboxCredentials).values({
        connectionId: connection.id,
        accessTokenEncrypted: encrypt(tokens.access_token!, tokenAad(stateRow.orgId, connection.id, nextVersion)),
        refreshTokenEncrypted: encrypt(tokens.refresh_token!, tokenAad(stateRow.orgId, connection.id, nextVersion)),
        expiresAt,
        credentialVersion: nextVersion,
        rotatedAt: now,
      }).onConflictDoUpdate({
        target: mailboxCredentials.connectionId,
        set: {
          accessTokenEncrypted: encrypt(tokens.access_token!, tokenAad(stateRow.orgId, connection.id, nextVersion)),
          refreshTokenEncrypted: encrypt(tokens.refresh_token!, tokenAad(stateRow.orgId, connection.id, nextVersion)),
          expiresAt,
          credentialVersion: nextVersion,
          rotatedAt: now,
        },
      });
      await tx.insert(mailboxAliases).values({
        orgId: stateRow.orgId,
        connectionId: connection.id,
        address: emailNorm,
        addressNorm: emailNorm,
        permissionSource: "primary",
        checkedAt: now,
      }).onConflictDoNothing();
      return connection.id;
    });
  } catch {
    return { ok: false, reason: "oauth_failed" };
  }
  if (existingSubject) {
    await suspendMailboxAutomation(stateRow.orgId, "mailbox_reauth");
  }
  return { ok: true, connectionId };
}

const refreshLocks = new Map<string, Promise<void>>();

async function refreshGmailAccessToken(connectionId: string): Promise<
  | { ok: true; accessToken: string }
  | { ok: false; reason: "reauth_required" | "refresh_failed" }
> {
  while (refreshLocks.has(connectionId)) await refreshLocks.get(connectionId);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  refreshLocks.set(connectionId, gate);
  try {
    const [row] = await db.select({
      connection: mailboxConnections,
      credential: mailboxCredentials,
    }).from(mailboxConnections)
      .innerJoin(mailboxCredentials, eq(mailboxCredentials.connectionId, mailboxConnections.id))
      .where(eq(mailboxConnections.id, connectionId))
      .limit(1);
    if (!row?.credential.refreshTokenEncrypted || row.connection.status !== "active") {
      return { ok: false, reason: "reauth_required" };
    }
    const config = gmailConfig();
    if (!config.configured || !config.clientId || !config.clientSecret) {
      return { ok: false, reason: "refresh_failed" };
    }
    const version = row.credential.credentialVersion;
    const refreshToken = decrypt(
      row.credential.refreshTokenEncrypted,
      tokenAad(row.connection.orgId, row.connection.id, version),
    );
    try {
      const oauth = new OAuth2Client({ clientId: config.clientId, clientSecret: config.clientSecret });
      oauth.setCredentials({ refresh_token: refreshToken });
      const refreshed = await oauth.refreshAccessToken();
      const tokens = refreshed.credentials;
      if (!tokens.access_token) throw new Error("missing access token");
      const nextVersion = version + 1;
      const nextRefreshToken = tokens.refresh_token ?? refreshToken;
      const updated = await db.update(mailboxCredentials).set({
        accessTokenEncrypted: encrypt(tokens.access_token, tokenAad(row.connection.orgId, row.connection.id, nextVersion)),
        refreshTokenEncrypted: encrypt(
          nextRefreshToken,
          tokenAad(row.connection.orgId, row.connection.id, nextVersion),
        ),
        expiresAt: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
        credentialVersion: nextVersion,
        rotatedAt: new Date(),
      }).where(and(
        eq(mailboxCredentials.connectionId, connectionId),
        eq(mailboxCredentials.credentialVersion, version),
      )).returning({ connectionId: mailboxCredentials.connectionId });
      if (updated.length === 0) {
        return refreshGmailAccessToken(connectionId);
      }
      await db.update(mailboxConnections).set({
        status: "active",
        lastRefreshedAt: new Date(),
        lastError: null,
        updatedAt: new Date(),
      }).where(eq(mailboxConnections.id, connectionId));
      return { ok: true, accessToken: tokens.access_token };
    } catch (error) {
      const message = error instanceof Error ? error.message.toLowerCase() : "";
      const explicitReauth = message.includes("invalid_grant")
        || message.includes("interaction_required")
        || message.includes("unauthorized_client");
      if (!explicitReauth) {
        await db.update(mailboxConnections).set({
          lastError: "refresh_failed",
          updatedAt: new Date(),
        }).where(eq(mailboxConnections.id, connectionId));
        return { ok: false, reason: "refresh_failed" };
      }
      await db.update(mailboxConnections).set({
        status: "reauth_required",
        lastError: "reauth_required",
        updatedAt: new Date(),
      }).where(eq(mailboxConnections.id, connectionId));
      return { ok: false, reason: "reauth_required" };
    }
  } finally {
    refreshLocks.delete(connectionId);
    release();
  }
}

async function getGmailAccessToken(connectionId: string): Promise<
  | { ok: true; accessToken: string; orgId: string; email: string }
  | { ok: false; reason: "reauth_required" | "refresh_failed" | "not_found" }
> {
  const [row] = await db.select({
    connection: mailboxConnections,
    credential: mailboxCredentials,
  }).from(mailboxConnections)
    .innerJoin(mailboxCredentials, eq(mailboxCredentials.connectionId, mailboxConnections.id))
    .where(eq(mailboxConnections.id, connectionId))
    .limit(1);
  if (!row) return { ok: false, reason: "not_found" };
  if (row.connection.status !== "active") return { ok: false, reason: "reauth_required" };
  if (row.credential.expiresAt && row.credential.expiresAt.getTime() > Date.now() + 5 * 60_000) {
    return {
      ok: true,
      accessToken: decrypt(
        row.credential.accessTokenEncrypted,
        tokenAad(row.connection.orgId, row.connection.id, row.credential.credentialVersion),
      ),
      orgId: row.connection.orgId,
      email: row.connection.primaryEmail,
    };
  }
  const refreshed = await refreshGmailAccessToken(connectionId);
  if (!refreshed.ok) return refreshed;
  return { ok: true, accessToken: refreshed.accessToken, orgId: row.connection.orgId, email: row.connection.primaryEmail };
}

async function buildRawMime(input: {
  from: string;
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo: string;
}): Promise<string> {
  const transporter = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
    newline: "unix",
  });
  const info = await transporter.sendMail({
    from: input.from,
    to: input.to,
    subject: input.subject,
    html: input.html,
    text: input.text,
    replyTo: input.replyTo,
  });
  const rawMessage = info.message as Buffer | string | NodeJS.ReadableStream;
  const message = Buffer.isBuffer(rawMessage)
    ? rawMessage
    : typeof rawMessage === "string"
      ? Buffer.from(rawMessage)
      : await new Promise<Buffer>((resolve, reject) => {
          const chunks: Buffer[] = [];
          rawMessage.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
          rawMessage.on("end", () => resolve(Buffer.concat(chunks)));
          rawMessage.on("error", reject);
        });
  return message.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function sendGmailMessage(input: {
  orgId: string;
  connectionId: string;
  identity: ResolvedSenderIdentity;
  to: string;
  subject: string;
  html: string;
  text?: string;
  allowUnvalidated?: boolean;
}): Promise<
  | { ok: true; providerMessageId: string }
  | { ok: false; state: "definitely_rejected" | "unknown"; code: string; retryAt?: Date }
> {
  const config = gmailConfig();
  const policy = await mailboxProviderApproval("google");
  if (!config.enabled || !config.configured || !policy.ok) {
    return { ok: false, state: "definitely_rejected", code: "gmail_policy_blocked" };
  }
  if (config.mode === "mock" && process.env.NODE_ENV !== "production") {
    return { ok: true, providerMessageId: `gmail_mock_${Date.now()}` };
  }
  const [connection] = await db.select().from(mailboxConnections).where(and(
    eq(mailboxConnections.id, input.connectionId),
    eq(mailboxConnections.orgId, input.orgId),
  )).limit(1);
  if (!connection || connection.status !== "active") {
    return { ok: false, state: "definitely_rejected", code: "mailbox_not_active" };
  }
  if (!input.allowUnvalidated && !connection.fromValidatedAt) {
    return { ok: false, state: "definitely_rejected", code: "mailbox_from_unvalidated" };
  }
  if (input.identity.fromEmail.toLowerCase() !== connection.primaryEmail.toLowerCase()) {
    return { ok: false, state: "definitely_rejected", code: "mailbox_from_mismatch" };
  }
  let access = await getGmailAccessToken(input.connectionId);
  if (!access.ok) return { ok: false, state: "definitely_rejected", code: access.reason };
  const raw = await buildRawMime({
    from: `"${input.identity.fromName.replace(/["\r\n]/g, "")}" <${connection.primaryEmail}>`,
    to: input.to,
    subject: input.subject,
    html: input.html,
    text: input.text,
    replyTo: input.identity.replyToEmail,
  });
  try {
    const send = (accessToken: string) => fetch(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ raw }),
        signal: AbortSignal.timeout(15_000),
      },
    );
    let response = await send(access.accessToken);
    if (response.status === 401) {
      const refreshed = await refreshGmailAccessToken(input.connectionId);
      if (!refreshed.ok) {
        return { ok: false, state: "definitely_rejected", code: refreshed.reason };
      }
      access = {
        ok: true,
        accessToken: refreshed.accessToken,
        orgId: input.orgId,
        email: connection.primaryEmail,
      };
      response = await send(refreshed.accessToken);
    }
    if (!response.ok) {
      const retryAfter = Number(response.headers.get("retry-after") ?? 0);
      const failure = classifyGmailFailure({ status: response.status, retryAfterSeconds: retryAfter || undefined });
      if (failure.state === "provider_blocked" || failure.state === "refresh_required") {
        await db.update(mailboxConnections).set({
          status: failure.state === "refresh_required" ? "reauth_required" : "provider_blocked",
          lastError: `gmail_http_${response.status}`,
          updatedAt: new Date(),
        }).where(eq(mailboxConnections.id, connection.id));
      }
      if (failure.state === "rate_limited") {
        return { ok: false, state: "definitely_rejected", code: "gmail_rate_limited", retryAt: new Date(Date.now() + failure.retryAfterSeconds * 1000) };
      }
      if (failure.state === "provider_blocked" || failure.state === "refresh_required") {
        return {
          ok: false,
          state: "definitely_rejected",
          code: failure.state === "refresh_required" ? "gmail_reauth_required" : "gmail_provider_blocked",
        };
      }
      return { ok: false, state: "unknown", code: `gmail_http_${response.status}` };
    }
    const data = await response.json() as { id?: string };
    if (!data.id) return { ok: false, state: "unknown", code: "gmail_missing_message_id" };
    const checkedAt = new Date();
    await db.update(mailboxConnections).set({
      status: "active",
      fromValidatedAt: connection.fromValidatedAt ?? checkedAt,
      healthStatus: "fresh",
      lastHealthCheckedAt: checkedAt,
      capabilitiesJson: withMailboxValidationOrigin(connection.capabilitiesJson, "live"),
      capabilitiesCheckedAt: checkedAt,
      updatedAt: checkedAt,
    }).where(eq(mailboxConnections.id, connection.id));
    return { ok: true, providerMessageId: data.id };
  } catch {
    return { ok: false, state: "unknown", code: "gmail_result_unknown" };
  }
}

export async function testGmailConnection(input: {
  orgId: string;
  connectionId: string;
  recipient: string;
}): Promise<{ ok: true; providerMessageId: string } | { ok: false; reason: string }> {
  const [connection] = await db.select().from(mailboxConnections).where(and(
    eq(mailboxConnections.id, input.connectionId),
    eq(mailboxConnections.orgId, input.orgId),
  )).limit(1);
  if (!connection) return { ok: false, reason: "not_found" };
  const [org] = await db.select().from(orgs).where(eq(orgs.id, input.orgId)).limit(1);
  if (!org) return { ok: false, reason: "org_not_found" };
  const [reply] = await db.select().from(emailReplyAddresses).where(and(
    eq(emailReplyAddresses.orgId, input.orgId),
    eq(emailReplyAddresses.isDefault, true),
    eq(emailReplyAddresses.status, "verified"),
  )).limit(1);
  if (!reply) return { ok: false, reason: "reply_to_not_ready" };
  const policy = await mailboxProviderApproval("google");
  if (!policy.ok || !policy.account) return { ok: false, reason: "policy_blocked" };
  const identity: ResolvedSenderIdentity = {
    source: "mailbox",
    transportKind: "gmail_api",
    provider: "google",
    fromEmail: connection.primaryEmail,
    fromName: connection.fromName ?? org.brandName,
    replyToEmail: reply.emailNorm,
    domainId: null,
    connectionId: null,
    transportConnectionId: connection.id,
    providerAccountId: policy.account.id,
    sendingKeyReference: connection.id,
    identityRevision: connection.identityRevision,
    credentialVersion: null,
    capabilities: {
      deliveryEvents: false,
      complaintEvents: false,
      sentCopy: true,
      readReplies: false,
    },
    versionHash: "",
  };
  const result = await sendGmailMessage({
    orgId: input.orgId,
    connectionId: connection.id,
    identity,
    to: input.recipient,
    subject: "Oweline Gmail sending identity test",
    html: `<p>This test message was sent from ${connection.primaryEmail}.</p><p>Reply-To: ${reply.emailNorm}</p>`,
    allowUnvalidated: true,
  });
  return result.ok
    ? { ok: true, providerMessageId: result.providerMessageId }
    : { ok: false, reason: result.code };
}

export async function disconnectGmailConnection(input: {
  orgId: string;
  connectionId: string;
}): Promise<{ ok: true } | { ok: false; reason: "not_found" }> {
  const [row] = await db.select({
    connection: mailboxConnections,
    credential: mailboxCredentials,
  }).from(mailboxConnections)
    .leftJoin(mailboxCredentials, eq(mailboxCredentials.connectionId, mailboxConnections.id))
    .where(and(
      eq(mailboxConnections.id, input.connectionId),
      eq(mailboxConnections.orgId, input.orgId),
    ))
    .limit(1);
  if (!row) return { ok: false, reason: "not_found" };
  if (row.credential?.refreshTokenEncrypted) {
    try {
      const version = row.credential.credentialVersion;
      const refreshToken = decrypt(
        row.credential.refreshTokenEncrypted,
        tokenAad(row.connection.orgId, row.connection.id, version),
      );
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(refreshToken)}`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      // Local credential deletion is authoritative for stopping Oweline access.
    }
  }
  await db.transaction(async (tx) => {
    await tx.update(mailboxConnections).set({
      status: "user_disconnected",
      revokedAt: new Date(),
      updatedAt: new Date(),
    }).where(eq(mailboxConnections.id, row.connection.id));
    await tx.delete(mailboxCredentials).where(eq(mailboxCredentials.connectionId, row.connection.id));
  });
  return { ok: true };
}
