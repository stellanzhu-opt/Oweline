import {
  createHash,
  createPublicKey,
  randomBytes,
  verify as verifySignature,
} from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  mailboxAliases,
  mailboxConnections,
  mailboxCredentials,
  mailboxOauthStates,
  automationAuthorizations,
} from "@/db/schema";
import { getAppUrl } from "@/lib/app-url";
import { decrypt, encrypt, hashToken } from "@/lib/crypto";
import { getOrgTier } from "@/lib/plans/plan";
import { normalizeEmail } from "@/lib/security/identity";
import {
  GRAPH_SCOPES,
  MICROSOFT_CALLBACK_PATH,
  buildMicrosoftConsentUrl,
  classifyGraphFailure,
  pickMicrosoftPrimaryEmail,
} from "./microsoft";
import { mailboxProviderApproval } from "./provider-policy";
import { countOccupiedMailboxConnections } from "./mailbox-limits";
import { withMailboxValidationOrigin } from "./mailbox-readiness";
import type { ResolvedSenderIdentity } from "./sending-identity";

export const GRAPH_OAUTH_STATE_TTL_MS = 10 * 60_000;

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

type GraphConfig = {
  enabled: boolean;
  mode: "mock" | "live";
  clientId?: string;
  clientSecret?: string;
  tenant: string;
  configured: boolean;
};

function graphConfig(env: NodeJS.ProcessEnv = process.env): GraphConfig {
  const enabled = env.GRAPH_SEND_ENABLED === "true";
  const mode = env.GRAPH_SEND_MODE === "live" || env.NODE_ENV === "production"
    ? "live"
    : "mock";
  const clientId = env.GRAPH_OAUTH_CLIENT_ID?.trim();
  const clientSecret = env.GRAPH_OAUTH_CLIENT_SECRET?.trim();
  return {
    enabled,
    mode,
    clientId,
    clientSecret,
    tenant: env.GRAPH_OAUTH_TENANT?.trim() || "common",
    configured: Boolean(enabled && clientId && clientSecret),
  };
}

export function isGraphSendConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return graphConfig(env).configured;
}

function tokenAad(orgId: string, connectionId: string, version: number) {
  return `${orgId}:${connectionId}:microsoft:${version}`;
}

function verifierAad(orgId: string, userId: string) {
  return `${orgId}:${userId}:graph-oauth`;
}

function decodePart<T>(value: string): T {
  return JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as T;
}

async function verifyMicrosoftIdToken(input: {
  idToken: string;
  clientId: string;
  tenant: string;
  nonceHash: string;
}): Promise<{
  oid: string;
  tid: string;
  issuer: string;
  preferredUsername?: string;
}> {
  const parts = input.idToken.split(".");
  if (parts.length !== 3) throw new Error("graph_id_token_malformed");
  const header = decodePart<{ alg?: string; kid?: string; typ?: string }>(parts[0]);
  const payload = decodePart<{
    aud?: string;
    exp?: number;
    nbf?: number;
    iss?: string;
    oid?: string;
    tid?: string;
    nonce?: string;
    preferred_username?: string;
  }>(parts[1]);
  if (header.alg !== "RS256" || !header.kid) throw new Error("graph_id_token_alg");
  if (!payload.oid || !payload.tid || !payload.iss || payload.aud !== input.clientId) {
    throw new Error("graph_id_token_claims");
  }
  if (!payload.exp || payload.exp * 1000 <= Date.now()) throw new Error("graph_id_token_expired");
  if (payload.nbf && payload.nbf * 1000 > Date.now() + 60_000) {
    throw new Error("graph_id_token_not_yet_valid");
  }
  if (!payload.nonce || hashToken(payload.nonce) !== input.nonceHash) {
    throw new Error("graph_id_token_nonce");
  }
  const expectedIssuer = `https://login.microsoftonline.com/${payload.tid}/v2.0`;
  if (payload.iss !== expectedIssuer) throw new Error("graph_id_token_issuer");

  const openIdUrl = `https://login.microsoftonline.com/${encodeURIComponent(input.tenant)}/v2.0/.well-known/openid-configuration`;
  const metadataResponse = await fetch(openIdUrl, { signal: AbortSignal.timeout(10_000) });
  if (!metadataResponse.ok) throw new Error("graph_openid_metadata");
  const metadata = await metadataResponse.json() as { jwks_uri?: string };
  if (!metadata.jwks_uri) throw new Error("graph_jwks_missing");
  const jwksResponse = await fetch(metadata.jwks_uri, { signal: AbortSignal.timeout(10_000) });
  if (!jwksResponse.ok) throw new Error("graph_jwks");
  const jwks = await jwksResponse.json() as {
    keys?: Array<JsonWebKey & { kid?: string }>;
  };
  const jwk = jwks.keys?.find((key) => key.kid === header.kid);
  if (!jwk) throw new Error("graph_jwk_missing");
  const publicKey = createPublicKey({
    key: { ...jwk } as import("node:crypto").JsonWebKey,
    format: "jwk",
  });
  const valid = verifySignature(
    "RSA-SHA256",
    Buffer.from(`${parts[0]}.${parts[1]}`),
    publicKey,
    Buffer.from(parts[2], "base64url"),
  );
  if (!valid) throw new Error("graph_id_token_signature");
  return {
    oid: payload.oid,
    tid: payload.tid,
    issuer: payload.iss,
    preferredUsername: payload.preferred_username,
  };
}

export type GraphOAuthStart =
  | { ok: true; url: string }
  | { ok: false; reason: "not_configured" | "disabled" | "policy_blocked" };

export async function startGraphOAuth(input: {
  orgId: string;
  userId: string;
  email: string;
  sessionId: string;
  sessionVersion: number;
  env?: NodeJS.ProcessEnv;
}): Promise<GraphOAuthStart> {
  const env = input.env ?? process.env;
  const config = graphConfig(env);
  if (!config.configured || !config.clientId) return { ok: false, reason: "not_configured" };
  if (!config.enabled) return { ok: false, reason: "disabled" };
  const policy = await mailboxProviderApproval("microsoft", env);
  if (!policy.ok) return { ok: false, reason: "policy_blocked" };

  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const nonce = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const redirectUri = getAppUrl() + MICROSOFT_CALLBACK_PATH;
  await db.insert(mailboxOauthStates).values({
    stateHash: hashToken(state),
    orgId: input.orgId,
    userId: input.userId,
    sessionId: input.sessionId,
    sessionVersion: input.sessionVersion,
    provider: "microsoft",
    purpose: "graph_send",
    codeVerifierEncrypted: encrypt(verifier, verifierAad(input.orgId, input.userId)),
    nonceHash: hashToken(nonce),
    redirectUri,
    expiresAt: new Date(Date.now() + GRAPH_OAUTH_STATE_TTL_MS),
  });
  return {
    ok: true,
    url: buildMicrosoftConsentUrl({
      clientId: config.clientId,
      tenant: config.tenant,
      redirectUri,
      state,
      codeChallenge: challenge,
      loginHint: input.email,
      nonce,
    }),
  };
}

export type GraphCallbackResult =
  | { ok: true; connectionId: string }
  | {
      ok: false;
      reason:
        | "state_invalid"
        | "oauth_failed"
        | "email_unverified"
        | "already_linked"
        | "connection_limit"
        | "not_configured"
        | "policy_blocked";
    };

export async function completeGraphOAuth(input: {
  state: string;
  code: string;
  current: {
    user: { id: string; sessionVersion: number };
    session: { id: string };
  };
  env?: NodeJS.ProcessEnv;
}): Promise<GraphCallbackResult> {
  const env = input.env ?? process.env;
  const config = graphConfig(env);
  if (!config.configured || !config.clientId || !config.clientSecret) {
    return { ok: false, reason: "not_configured" };
  }
  const policy = await mailboxProviderApproval("microsoft", env);
  if (!policy.ok) return { ok: false, reason: "policy_blocked" };
  const [stateRow] = await db.select().from(mailboxOauthStates).where(and(
    eq(mailboxOauthStates.stateHash, hashToken(input.state)),
    eq(mailboxOauthStates.provider, "microsoft"),
    eq(mailboxOauthStates.purpose, "graph_send"),
    isNull(mailboxOauthStates.usedAt),
    gt(mailboxOauthStates.expiresAt, new Date()),
  )).limit(1);
  if (
    !stateRow
    || stateRow.userId !== input.current.user.id
    || stateRow.sessionId !== input.current.session.id
    || stateRow.sessionVersion !== input.current.user.sessionVersion
    || stateRow.expiresAt.getTime() <= Date.now()
    || !stateRow.nonceHash
  ) {
    return { ok: false, reason: "state_invalid" };
  }
  const consumed = await db.update(mailboxOauthStates)
    .set({ usedAt: new Date() })
    .where(and(eq(mailboxOauthStates.id, stateRow.id), isNull(mailboxOauthStates.usedAt)))
    .returning({ id: mailboxOauthStates.id });
  if (consumed.length === 0) return { ok: false, reason: "state_invalid" };

  let tokenResponse: {
    access_token?: string;
    refresh_token?: string;
    id_token?: string;
    expires_in?: number;
    scope?: string;
  };
  try {
    const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(config.tenant)}/oauth2/v2.0/token`;
    const response = await fetch(tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code: input.code,
        redirect_uri: stateRow.redirectUri,
        grant_type: "authorization_code",
        code_verifier: decrypt(
          stateRow.codeVerifierEncrypted,
          verifierAad(stateRow.orgId, stateRow.userId),
        ),
        scope: GRAPH_SCOPES.join(" "),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return { ok: false, reason: "oauth_failed" };
    tokenResponse = await response.json() as typeof tokenResponse;
  } catch {
    return { ok: false, reason: "oauth_failed" };
  }
  if (!tokenResponse.access_token || !tokenResponse.refresh_token || !tokenResponse.id_token) {
    return { ok: false, reason: "oauth_failed" };
  }
  const grantedScopes = (tokenResponse.scope ?? "").split(/\s+/).filter(Boolean);
  if (!GRAPH_SCOPES.every((scope) => grantedScopes.includes(scope))) {
    return { ok: false, reason: "oauth_failed" };
  }
  let identity;
  try {
    identity = await verifyMicrosoftIdToken({
      idToken: tokenResponse.id_token,
      clientId: config.clientId,
      tenant: config.tenant,
      nonceHash: stateRow.nonceHash,
    });
  } catch {
    return { ok: false, reason: "oauth_failed" };
  }
  let profile: { mail?: string | null; userPrincipalName?: string | null };
  try {
    const response = await fetch(
      "https://graph.microsoft.com/v1.0/me?$select=id,mail,userPrincipalName",
      {
        headers: { authorization: `Bearer ${tokenResponse.access_token}` },
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!response.ok) return { ok: false, reason: "oauth_failed" };
    profile = await response.json() as typeof profile;
  } catch {
    return { ok: false, reason: "oauth_failed" };
  }
  const primaryEmail = pickMicrosoftPrimaryEmail(profile);
  if (!primaryEmail) return { ok: false, reason: "email_unverified" };
  const emailNorm = normalizeEmail(primaryEmail);
  const subject = `${identity.tid}:${identity.oid}`;
  const [existingSubject] = await db.select().from(mailboxConnections).where(and(
    eq(mailboxConnections.provider, "microsoft"),
    eq(mailboxConnections.providerSubject, subject),
  )).limit(1);
  if (existingSubject && existingSubject.orgId !== stateRow.orgId) {
    return { ok: false, reason: "already_linked" };
  }
  const tier = (await getOrgTier(stateRow.orgId)).tier;
  if (!existingSubject) {
    if (await countOccupiedMailboxConnections(stateRow.orgId) >= tier.maxMailboxConnections) {
      return { ok: false, reason: "connection_limit" };
    }
  }
  const now = new Date();
  const expiresAt = tokenResponse.expires_in
    ? new Date(Date.now() + tokenResponse.expires_in * 1000)
    : null;
  const scopes = grantedScopes;
  try {
    const connectionId = await db.transaction(async (tx) => {
      const [connection] = existingSubject
        ? await tx.update(mailboxConnections).set({
            primaryEmail: emailNorm,
            emailNorm,
            issuer: identity.issuer,
            providerTenantId: identity.tid,
            providerAccountId: policy.account.id,
            transportKind: "graph",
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
          }).where(eq(mailboxConnections.id, existingSubject.id)).returning({ id: mailboxConnections.id })
        : await tx.insert(mailboxConnections).values({
            orgId: stateRow.orgId,
            userId: stateRow.userId,
            providerAccountId: policy.account.id,
            provider: "microsoft",
            transportKind: "graph",
            providerSubject: subject,
            issuer: identity.issuer,
            providerTenantId: identity.tid,
            primaryEmail: emailNorm,
            emailNorm,
            fromName: null,
            grantedScopes: scopes,
            status: "active",
            healthStatus: "pending_test",
            lastAuthenticatedAt: now,
            fromValidatedAt: null,
            updatedAt: now,
          }).returning({ id: mailboxConnections.id });
      const [existingCredential] = await tx.select({ version: mailboxCredentials.credentialVersion })
        .from(mailboxCredentials)
        .where(eq(mailboxCredentials.connectionId, connection.id))
        .limit(1);
      const nextVersion = (existingCredential?.version ?? 0) + 1;
      await tx.insert(mailboxCredentials).values({
        connectionId: connection.id,
        accessTokenEncrypted: encrypt(tokenResponse.access_token!, tokenAad(stateRow.orgId, connection.id, nextVersion)),
        refreshTokenEncrypted: encrypt(tokenResponse.refresh_token!, tokenAad(stateRow.orgId, connection.id, nextVersion)),
        expiresAt,
        credentialVersion: nextVersion,
        rotatedAt: now,
      }).onConflictDoUpdate({
        target: mailboxCredentials.connectionId,
        set: {
          accessTokenEncrypted: encrypt(tokenResponse.access_token!, tokenAad(stateRow.orgId, connection.id, nextVersion)),
          refreshTokenEncrypted: encrypt(tokenResponse.refresh_token!, tokenAad(stateRow.orgId, connection.id, nextVersion)),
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
    if (existingSubject) {
      await suspendMailboxAutomation(stateRow.orgId, "mailbox_reauth");
    }
    return { ok: true, connectionId };
  } catch {
    return { ok: false, reason: "oauth_failed" };
  }
}

async function getGraphAccessToken(connectionId: string, forceRefresh = false): Promise<
  | { ok: true; accessToken: string; email: string; orgId: string; credentialVersion: number }
  | { ok: false; code: "graph_reauth_required" | "graph_refresh_failed" | "graph_not_found" }
> {
  const [row] = await db.select({
    connection: mailboxConnections,
    credential: mailboxCredentials,
  }).from(mailboxConnections)
    .innerJoin(mailboxCredentials, eq(mailboxCredentials.connectionId, mailboxConnections.id))
    .where(eq(mailboxConnections.id, connectionId))
    .limit(1);
  if (!row) return { ok: false, code: "graph_not_found" };
  if (row.connection.status !== "active") return { ok: false, code: "graph_reauth_required" };
  if (
    !forceRefresh
    && row.credential.expiresAt
    && row.credential.expiresAt.getTime() > Date.now() + 5 * 60_000
  ) {
    return {
      ok: true,
      accessToken: decrypt(
        row.credential.accessTokenEncrypted,
        tokenAad(row.connection.orgId, row.connection.id, row.credential.credentialVersion),
      ),
      email: row.connection.primaryEmail,
      orgId: row.connection.orgId,
      credentialVersion: row.credential.credentialVersion,
    };
  }
  if (!row.credential.refreshTokenEncrypted) {
    return { ok: false, code: "graph_reauth_required" };
  }
  const config = graphConfig();
  if (!config.configured || !config.clientId || !config.clientSecret) {
    return { ok: false, code: "graph_refresh_failed" };
  }
  try {
    const refreshToken = decrypt(
      row.credential.refreshTokenEncrypted,
      tokenAad(row.connection.orgId, row.connection.id, row.credential.credentialVersion),
    );
    const response = await fetch(
      `https://login.microsoftonline.com/${encodeURIComponent(config.tenant)}/oauth2/v2.0/token`,
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: config.clientId,
          client_secret: config.clientSecret,
          grant_type: "refresh_token",
          refresh_token: refreshToken,
          scope: GRAPH_SCOPES.join(" "),
        }),
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!response.ok) {
      const retryable = response.status === 429 || response.status >= 500;
      return { ok: false, code: retryable ? "graph_refresh_failed" : "graph_reauth_required" };
    }
    const tokens = await response.json() as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!tokens.access_token) return { ok: false, code: "graph_refresh_failed" };
    const nextVersion = row.credential.credentialVersion + 1;
    const updated = await db.update(mailboxCredentials).set({
      accessTokenEncrypted: encrypt(
        tokens.access_token,
        tokenAad(row.connection.orgId, row.connection.id, nextVersion),
      ),
      refreshTokenEncrypted: encrypt(
        tokens.refresh_token ?? refreshToken,
        tokenAad(row.connection.orgId, row.connection.id, nextVersion),
      ),
      expiresAt: tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000) : null,
      credentialVersion: nextVersion,
      rotatedAt: new Date(),
    }).where(and(
      eq(mailboxCredentials.connectionId, connectionId),
      eq(mailboxCredentials.credentialVersion, row.credential.credentialVersion),
    )).returning({ connectionId: mailboxCredentials.connectionId });
    if (updated.length === 0) return getGraphAccessToken(connectionId, true);
    await db.update(mailboxConnections).set({
      lastRefreshedAt: new Date(),
      healthStatus: "fresh",
      lastHealthCheckedAt: new Date(),
      lastError: null,
      updatedAt: new Date(),
    }).where(eq(mailboxConnections.id, connectionId));
    return {
      ok: true,
      accessToken: tokens.access_token,
      email: row.connection.primaryEmail,
      orgId: row.connection.orgId,
      credentialVersion: nextVersion,
    };
  } catch {
    return { ok: false, code: "graph_refresh_failed" };
  }
}

export async function sendGraphMessage(input: {
  orgId: string;
  connectionId: string;
  identity: ResolvedSenderIdentity;
  to: string;
  subject: string;
  html: string;
  allowUnvalidated?: boolean;
}) {
  const config = graphConfig();
  const policy = await mailboxProviderApproval("microsoft");
  if (!config.enabled || !config.configured || !policy.ok) {
    return { ok: false as const, state: "definitely_rejected" as const, code: "graph_policy_blocked" };
  }
  const [connection] = await db.select().from(mailboxConnections).where(and(
    eq(mailboxConnections.id, input.connectionId),
    eq(mailboxConnections.orgId, input.orgId),
    eq(mailboxConnections.provider, "microsoft"),
  )).limit(1);
  if (!connection || connection.status !== "active") {
    return { ok: false as const, state: "definitely_rejected" as const, code: "graph_mailbox_not_active" };
  }
  if (!input.allowUnvalidated && !connection.fromValidatedAt) {
    return { ok: false as const, state: "definitely_rejected" as const, code: "graph_from_unvalidated" };
  }
  if (input.identity.fromEmail.toLowerCase() !== connection.primaryEmail.toLowerCase()) {
    return { ok: false as const, state: "definitely_rejected" as const, code: "graph_from_mismatch" };
  }

  const attempt = async (
    forceRefresh: boolean,
  ): Promise<
    { ok: boolean; response?: Response; code?: string }
  > => {
    const access = await getGraphAccessToken(input.connectionId, forceRefresh);
    if (!access.ok) {
      return { ok: false, code: access.code };
    }
    const response = await fetch("https://graph.microsoft.com/v1.0/me/sendMail", {
      method: "POST",
      headers: {
        authorization: `Bearer ${access.accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        message: {
          subject: input.subject,
          body: { contentType: "HTML", content: input.html },
          toRecipients: [{ emailAddress: { address: input.to } }],
          replyTo: [{ emailAddress: { address: input.identity.replyToEmail } }],
        },
        saveToSentItems: true,
      }),
      signal: AbortSignal.timeout(20_000),
    });
    return response.ok
      ? { ok: true, response }
      : { ok: false, response, code: `graph_http_${response.status}` };
  };

  try {
    let result = await attempt(false);
    if (!result.response) {
      return {
        ok: false as const,
        state: "definitely_rejected" as const,
        code: result.code,
      };
    }
    if (!result.ok && result.response.status === 401) {
      result = await attempt(true);
      if (!result.response) {
        return {
          ok: false as const,
          state: "definitely_rejected" as const,
          code: result.code,
        };
      }
    }
    if (!result.ok) {
      const retryAfter = Number(result.response.headers.get("retry-after") ?? 0);
      const failure = classifyGraphFailure({
        status: result.response.status,
        retryAfterSeconds: retryAfter || undefined,
      });
      if (failure.state === "reauth_required") {
        await db.update(mailboxConnections).set({
          status: "reauth_required",
          lastError: "graph_http_401",
          updatedAt: new Date(),
        }).where(eq(mailboxConnections.id, connection.id));
      } else if (failure.state === "provider_blocked") {
        await db.update(mailboxConnections).set({
          status: "provider_blocked",
          lastError: `graph_http_${result.response.status}`,
          updatedAt: new Date(),
        }).where(eq(mailboxConnections.id, connection.id));
      }
      if (failure.state === "rate_limited") {
        return {
          ok: false as const,
          state: "definitely_rejected" as const,
          code: "graph_rate_limited",
          retryAt: new Date(Date.now() + failure.retryAfterSeconds * 1000),
        };
      }
      return {
        ok: false as const,
        state: failure.state === "unknown" ? "unknown" as const : "definitely_rejected" as const,
        code: failure.state === "unknown" ? "graph_result_unknown" : failure.state,
      };
    }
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
    return { ok: true as const, providerMessageId: null };
  } catch {
    return { ok: false as const, state: "unknown" as const, code: "graph_result_unknown" };
  }
}

export async function disconnectGraphConnection(input: {
  orgId: string;
  connectionId: string;
}): Promise<{ ok: true } | { ok: false; reason: "not_found" }> {
  const [connection] = await db.select().from(mailboxConnections).where(and(
    eq(mailboxConnections.id, input.connectionId),
    eq(mailboxConnections.orgId, input.orgId),
    eq(mailboxConnections.provider, "microsoft"),
  )).limit(1);
  if (!connection) return { ok: false, reason: "not_found" };
  await db.transaction(async (tx) => {
    await tx.update(mailboxConnections).set({
      status: "user_disconnected",
      revokedAt: new Date(),
      disconnectedReason: "user_disconnected",
      updatedAt: new Date(),
    }).where(eq(mailboxConnections.id, connection.id));
    await tx.delete(mailboxCredentials).where(eq(mailboxCredentials.connectionId, connection.id));
  });
  return { ok: true };
}
