"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { eq, and, inArray, isNull, sql } from "drizzle-orm";
import { db, getReadyDb } from "@/db";
import { signIn, signOut, DEMO_EMAIL, DEMO_PASSWORD } from "@/auth";
import { orgs, stripeConnections, dunningRules, dunningEvents, entitlementSegments, plansBilling, users, customers, invoices, paymentFailures, notificationChannels, callOutcomes, trialLedger, webhookEndpoints, webhookDeliveries, userConsents, legalSets, userLegalAcceptances, userMfa, accounts, stripeAuthorizations, automationAuthorizations, mailboxConnections } from "@/db/schema";
import { getProviderForConnection } from "@/lib/stripe/provider";
import { DUNNING_INSTRUCTIONS, type DunningInstruction } from "@/lib/email/templates";
import { importHistoricalInvoice } from "@/lib/stripe/backfill";
import { simulateConnect, simulateDisconnect, buildSimulatedEvent } from "@/lib/stripe/mock";
import { handleStripeEvent } from "@/lib/stripe/events";
import { runDunningCycle, approveAndSend, skipEvent } from "@/lib/dunning/engine";
import { mutateCase } from "@/lib/receivables/cases";
import { caseWorkflowEnabled } from "@/lib/receivables/case-rollout";
import { receivableCases } from "@/db/schema";
import { runHealthCheck } from "@/lib/audit";
import { hashPassword, signToken, verifyPassword, verifyToken } from "@/lib/crypto";
import { requireOrg, getSessionOrg, isEventOwnedByOrg, isInvoiceOwnedByOrg } from "@/lib/org";
import { getUserTier, isReadOnly, newTrialRow } from "@/lib/plans/plan";
import { checkOrgAccess, type AccessAction } from "@/lib/plans/entitlements";
import { canDelegateCategory } from "@/lib/plans/delegation";
import { buildAutoSendSnapshot, snapshotSha256 } from "@/lib/dunning/automation-auth";
import { ensureDefaultRules } from "@/lib/dunning/rules";
import { DEMO_USER_ID } from "@/db/seed";
import { RESET_TOKEN_TTL_MS } from "@/lib/password-reset";
import { expectedStripeLivemode, isDemoLoginAllowed, isLocalMockDeveloperMode, isMockStripeMode } from "@/lib/stripe/mode";
import { getAppUrl } from "@/lib/app-url";
import { authenticateCredentials, createPreauthToken, LoginBotCheckError } from "@/lib/security/credentials";
import { getRequestIdentity, getSignupAttribution, readSignupReferrerCookie } from "@/lib/security/request";
import { createAuthToken, consumeAuthToken } from "@/lib/security/auth-tokens";
import {
  createLoginChallenge,
  createMfaEnrollment,
  consumeRecoveryCode,
  disableMfa,
  enableMfa,
  verifyLoginChallenge,
  verifyTotpForUser,
} from "@/lib/security/mfa";
import { abuseKeyForEmail, isPlausibleEmail, normalizeEmail } from "@/lib/security/identity";
import { TERMS_VERSION } from "@/lib/security/signup";
import { LEGAL_SET_VERSION, STATEMENT_VERSION, currentLegalSetValues, isLegalReady, legalDocHashes, recordLegalAcceptance } from "@/lib/legal/version";
import { verifyTurnstile } from "@/lib/security/turnstile";
import { consumeAuthMailBudget, sendAuthEmail } from "@/lib/email/auth-mail";
import {
  OTP_RESEND_COOLDOWN_MS,
  attachChallengeToUser,
  createEmailChallenge,
  findConsumedSignupChallenge,
  latestChallengeAt,
  verifyEmailChallenge,
} from "@/lib/security/email-otp";
import { recordSecurityEvent } from "@/lib/security/events";
import { consumeRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";
import { markSessionMfa, revokeAllSessions, revokeOtherSessions, revokeSession } from "@/lib/security/session-store";
import { getCurrentUser, requireCurrentUser, requireRecentStepUp, requireVerifiedUser } from "@/lib/security/authz";
import { canUnlinkGoogleAccount } from "@/lib/security/oauth";
import { parseDisplayName, type ProfileUpdateState } from "@/lib/security/profile";
import { createPasswordSetupChallenge, PASSWORD_SETUP_COOKIE, verifyPasswordSetupCode } from "@/lib/security/password-setup";
import { GOOGLE_LINK_COOKIE, getPendingOAuth, isGoogleOAuthConfigured } from "@/lib/security/google-oauth";
import { createAccountWorkspace } from "@/lib/security/signup";
import { insertReceivablesEvent, recordReceivablesEvent } from "@/lib/receivables-telemetry";
import { workbenchEnabled } from "@/lib/receivables/rollout";
import { getOwnerOrgId, startSelfServeCheckout } from "@/lib/billing/checkout";
import { probeRestrictedKey, saveByoConnection } from "@/lib/stripe/connect";
import { isByoConnection, requiresWebhookSecret, validateByoKey } from "@/lib/stripe/byo-key";
import {
  resolveSenderIdentity,
  sanitizeSenderDisplayName,
  type SenderMode,
} from "@/lib/email/sending-identity";
import { sendEmail } from "@/lib/email/send";
import {
  createSendingDomain,
  refreshSendingDomain,
  removeReplyAddress,
  removeSendingDomain,
  saveConnectionSenderOverride,
  setDefaultReplyAddress,
  setDefaultMailboxConnection,
  setDefaultSendingDomain,
  setOrganizationSenderMode,
  startReplyVerification,
  verifyDomainOwnership,
  verifyReplyAddress,
} from "@/lib/email/identity-service";
import { disconnectGmailConnection } from "@/lib/email/gmail-service";
import { disconnectGraphConnection } from "@/lib/email/graph-service";
import { createSmtpConnection, disconnectSmtpConnection } from "@/lib/email/smtp-service";
import { CATALOG, isCycle, isTier, type Cycle, type Tier } from "@/lib/billing/catalog";
import { planChangeDecision } from "@/lib/billing/lifecycle";
import { buildUpgradeQuote } from "@/lib/billing/quotes";
import {
  cancelOpenRequests,
  createChangeRequest,
  findChangeRequestByIdempotencyKey,
  getChangeRequest,
  getOpenChangeRequest,
  transitionChangeRequest,
} from "@/lib/billing/change-requests";
import { cancelCreemSubscription } from "@/lib/billing/creem-contracts";
import { subscriptionCancellable } from "@/lib/billing/cancellation";
import { saveRetentionChoices, type RetentionInput } from "@/lib/billing/resource-locks";
import { billingFlagAllows } from "@/lib/billing/flags";
import { openEntitlementWindow } from "@/lib/billing/entitlements";
import { grantSendingBudget } from "@/lib/email/sending-budget";
import { getRefundEligibility } from "@/lib/billing/refund";
import {
  businessSendEnabled,
  checkoutAllowedForUser,
  CHECKOUT_DISABLED,
  BUSINESS_SENDING_DISABLED,
} from "@/lib/ops-switches";
import {
  catalogEntryFromProductId,
  fetchCreemSubscription,
  upgradeCreemSubscription,
  verifyCreemProduct,
} from "@/lib/billing/creem";
import { syncCreemSubscriptionSnapshot } from "@/lib/billing/creem-events";
import { enforceTierRuleLimits } from "@/lib/plans/rule-cap";
import { enforceTierStripeConnections } from "@/lib/plans/resource-cap";
import { isAllowedSlackWebhook } from "@/lib/notify/slack";
import { runWeeklyDigestForOrg } from "@/lib/reports/weekly-digest";
import {
  WEBHOOK_EVENTS,
  encryptWebhookSecret,
  generateWebhookSecret,
  type WebhookEventType,
} from "@/lib/webhooks/dispatch";
import { validateWebhookUrl } from "@/lib/webhooks/url-guard";
import { TIERS } from "@/lib/plans/gating";
import { isProtectedAdminPlan } from "@/lib/plans/access-policy";
import { hasRuleConditions, validateRuleConditions, type RuleConditions } from "@/lib/dunning/segments";

export async function signInDemoAction() {
  await getReadyDb();
  if (!isDemoLoginAllowed()) redirect("/login?error=demo_disabled");
  await signIn("credentials", { email: DEMO_EMAIL, password: DEMO_PASSWORD, redirectTo: "/dashboard" });
}

/** Starts Google OAuth. The provider remains hidden when its local config is absent. */
export async function startGoogleSignInAction(formData?: FormData) {
  await getReadyDb();
  if (!isGoogleOAuthConfigured()) redirect("/login?error=google_unavailable");

  const intentPlan = String(formData?.get("intentPlan") ?? "");
  const intentCycle = String(formData?.get("intentCycle") ?? "");
  if ((intentPlan === "starter" || intentPlan === "growth") && isCycle(intentCycle)) {
    (await cookies()).set("cr_billing_intent", signToken({ plan: intentPlan, cycle: intentCycle }, 24 * 60 * 60_000), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 24 * 60 * 60,
    });
  }
  await signIn("google", { redirectTo: "/oauth/google/continue" });
}

/** Real-account login: the editable form posts here (demo button stays below). */
export async function signInCredentialsAction(formData: FormData) {
  await getReadyDb();
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  const password = String(formData.get("password") ?? "");
  const identity = await getRequestIdentity();
  let authenticated;
  try {
    authenticated = await authenticateCredentials(email, password, {
      ...identity,
      turnstileToken: String(formData.get("cf-turnstile-response") ?? ""),
    });
  } catch (error) {
    if (error instanceof LoginBotCheckError) redirect("/login?error=turnstile");
    throw error;
  }
  if (!authenticated) redirect("/login?error=credentials");
  if (authenticated.mfaEnabled) {
    const challenge = await createLoginChallenge(authenticated.id);
    const cookieStore = await cookies();
    cookieStore.set("cr_mfa_challenge", challenge, {
      httpOnly: true,
      path: "/",
      maxAge: 300,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });
    redirect("/login/mfa");
  }
  const preauthToken = createPreauthToken(authenticated.id);
  await signIn("credentials", { preauthToken, redirectTo: "/dashboard" });
}

export async function signInMfaAction(formData: FormData) {
  await getReadyDb();
  const cookieStore = await cookies();
  const challenge = cookieStore.get("cr_mfa_challenge")?.value ?? "";
  const pending = await getPendingOAuth();
  const pendingChallenge = pending?.kind === "mfa" ? pending.challengeToken ?? "" : "";
  const activeChallenge = pendingChallenge || challenge;
  const code = String(formData.get("code") ?? "").trim();
  const result = activeChallenge ? await verifyLoginChallenge(activeChallenge, code) : null;
  if (!result) {
    await recordSecurityEvent({ type: "mfa.failed", userId: pending?.kind === "mfa" ? pending.userId : undefined });
    redirect("/login/mfa?error=invalid");
  }
  if (pending?.kind === "mfa" && result.userId !== pending.userId) {
    await recordSecurityEvent({ type: "mfa.failed", userId: pending.userId, metadata: { reason: "challenge_user_mismatch" } });
    redirect("/login/mfa?error=invalid");
  }
  await recordSecurityEvent({ type: "mfa.completed", userId: result.userId, metadata: { login: true } });
  cookieStore.delete("cr_mfa_challenge");
  if (pending?.kind === "mfa") {
    await recordSecurityEvent({
      type: "login.success",
      userId: result.userId,
      metadata: { method: "google", mfa: true },
    });
  }
  const preauthToken = createPreauthToken(result.userId, 90_000, result.mfaAt);
  await signIn("credentials", { preauthToken, redirectTo: "/dashboard" });
}

/** Link Google only after a recent MFA step-up and keep the existing session. */
export async function startGoogleLinkAction() {
  const current = await requireRecentStepUp();
  if (!isGoogleOAuthConfigured()) redirect("/dashboard/settings/security?error=google_unavailable");
  const linkToken = signToken({
    purpose: "google_link",
    userId: current.user.id,
    sessionId: current.session.id,
    sessionVersion: current.user.sessionVersion,
  }, 10 * 60_000);
  (await cookies()).set(GOOGLE_LINK_COOKIE, linkToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 10 * 60,
  });
  await signIn("google", { redirectTo: "/dashboard/settings/security" });
}

export async function unlinkGoogleAction() {
  const current = await requireRecentStepUp();
  const [googleAccount] = await db.select({ id: accounts.id }).from(accounts).where(and(
    eq(accounts.userId, current.user.id),
    eq(accounts.provider, "google"),
  )).limit(1);
  if (!googleAccount) redirect("/dashboard/settings/security?error=google_not_linked");
  const otherProviders = await db.select({ id: accounts.id }).from(accounts).where(and(
    eq(accounts.userId, current.user.id),
    sql`${accounts.provider} <> 'google'`,
  ));
  if (!canUnlinkGoogleAccount({
    passwordHash: current.user.passwordHash,
    otherLinkedProviders: otherProviders.length,
  })) {
    redirect("/dashboard/settings/security?error=google_unlink_last");
  }
  await db.delete(accounts).where(and(
    eq(accounts.id, googleAccount.id),
    eq(accounts.userId, current.user.id),
  ));
  await recordSecurityEvent({ type: "account.google_unlinked", userId: current.user.id, metadata: { provider: "google" } });
  redirect("/dashboard/settings/security?google=unlinked");
}

/** Re-authenticate the current database session for a sensitive operation. */
export async function verifyStepUpAction(formData: FormData) {
  const current = await requireVerifiedUser();
  if (!current.user.mfaEnabled) redirect("/dashboard/settings/security");
  const code = String(formData.get("code") ?? "").trim();
  const result = await verifyTotpForUser(current.user.id, code);
  if (!result.ok && (result.reason === "rate_limited" || !(await consumeRecoveryCode(current.user.id, code)))) {
    await recordSecurityEvent({ type: "mfa.failed", userId: current.user.id, metadata: { stepUp: true } });
    redirect("/dashboard/settings/security?stepup=1&error=invalid_code");
  }
  const updated = await markSessionMfa(current.session.id, current.user.id);
  if (!updated) redirect("/login");
  await recordSecurityEvent({ type: "mfa.completed", userId: current.user.id, metadata: { stepUp: true } });
  revalidatePath("/dashboard/settings/security");
  redirect("/dashboard/settings/security?stepup=ok");
}

export async function verifyEmailAction(formData: FormData) {
  await getReadyDb();
  const token = String(formData.get("token") ?? "");
  const result = await consumeAuthToken(token, "email_verify");
  if (!result) redirect("/verify-email?error=invalid");
  const verifiedAt = new Date();
  await db.transaction(async (tx) => {
    const [user] = await tx.update(users).set({ emailVerifiedAt: verifiedAt }).where(eq(users.id, result.userId)).returning({
      id: users.id,
      email: users.emailNormalized,
    });
    if (!user) return;
    await tx.update(orgs).set({
      replyToVerifiedAt: verifiedAt,
    }).where(and(
      eq(orgs.ownerUserId, user.id),
      eq(orgs.replyToEmail, user.email),
    ));
  });
  await recordSecurityEvent({ type: "email.verified", userId: result.userId });
  redirect("/dashboard");
}

export async function resendVerificationAction() {
  const current = await requireCurrentUser();
  if (current.user.emailVerifiedAt) redirect("/dashboard");
  const limited = await consumeRateLimit("email-verify:user", current.user.id, RATE_LIMITS.emailVerifyUser, { failClosed: true });
  if (!limited.allowed) redirect("/verify-email?error=rate_limited");
  if (!(await consumeAuthMailBudget())) redirect("/verify-email?error=rate_limited");
  const token = await createAuthToken(current.user.id, "email_verify", 24 * 60 * 60_000);
  const url = `${getAppUrl()}/verify-email?token=${encodeURIComponent(token)}`;
  try {
    await sendAuthEmail({
      userId: current.user.id,
      to: current.user.email,
      subject: "Verify your Oweline email",
      template: "email_verify",
      html: `<p>Verify your Oweline email to enable Stripe connection and sending.</p><p><a href="${url}">Verify email</a></p>`,
      text: `Verify your Oweline email: ${url}`,
    });
  } catch {
    console.error("[auth] verification resend failed");
  }
  redirect("/verify-email?sent=1");
}

export async function setupMfaAction() {
  const current = await requireVerifiedUser();
  if (current.user.mfaEnabled) redirect("/dashboard/settings/security");
  await createMfaEnrollment(current.user.id, current.user.email);
  revalidatePath("/dashboard/settings/security");
  redirect("/dashboard/settings/security?setup=1");
}

export async function enableMfaAction(formData: FormData) {
  const current = await requireVerifiedUser();
  const code = String(formData.get("code") ?? "").trim();
  const recoveryCodes = await enableMfa(current.user.id, code);
  if (!recoveryCodes) redirect("/dashboard/settings/security?error=invalid_code");
  await revokeOtherSessions(current.user.id, current.session.id);
  await markSessionMfa(current.session.id, current.user.id);
  const cookieStore = await cookies();
  cookieStore.set("cr_mfa_recovery", signToken({ codes: recoveryCodes }, 5 * 60_000), {
    httpOnly: true,
    path: "/",
    maxAge: 300,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
  await recordSecurityEvent({ type: "mfa.enabled", userId: current.user.id });
  redirect("/dashboard/settings/security?recovery=1");
}

export async function disableMfaAction(formData: FormData) {
  const current = await requireRecentStepUp();
  const password = String(formData.get("password") ?? "");
  const code = String(formData.get("code") ?? "");
  if (current.user.passwordHash && !(await verifyPassword(password, current.user.passwordHash))) {
    redirect("/dashboard/settings/security?error=invalid_password");
  }
  const verified = await verifyTotpForUser(current.user.id, code);
  if (!verified.ok) redirect("/dashboard/settings/security?error=invalid_code");
  await disableMfa(current.user.id);
  await revokeOtherSessions(current.user.id, current.session.id);
  await recordSecurityEvent({ type: "mfa.disabled", userId: current.user.id });
  redirect("/dashboard/settings/security?disabled=1");
}

export async function updateDisplayNameAction(_previous: ProfileUpdateState, formData: FormData): Promise<ProfileUpdateState> {
  const current = await requireVerifiedUser();
  const parsed = parseDisplayName(String(formData.get("name") ?? ""));
  if (!parsed.ok) return { error: "invalid_name", saved: false };
  await db.update(users).set({ name: parsed.name }).where(eq(users.id, current.user.id));
  await recordSecurityEvent({ type: "account.profile_updated", userId: current.user.id, metadata: { field: "name" } });
  revalidatePath("/dashboard", "layout");
  return { error: null, saved: true };
}

export async function requestPasswordSetupCodeAction() {
  const current = await requireRecentStepUp();
  if (current.user.passwordHash) redirect("/dashboard/settings/security");
  const identity = await getRequestIdentity();
  const emailNorm = normalizeEmail(current.user.email);
  const limits = await Promise.all([
    consumeRateLimit("password-setup:user", current.user.id, RATE_LIMITS.passwordResetEmail, { failClosed: true }),
    consumeRateLimit("password-setup:ip", identity.ipHash, RATE_LIMITS.passwordResetIp, { failClosed: true }),
  ]);
  if (limits.some((limit) => !limit.allowed)) redirect("/dashboard/settings/security?error=rate_limited");
  const last = await latestChallengeAt(emailNorm, "reset");
  if (last && Date.now() - last.getTime() < OTP_RESEND_COOLDOWN_MS) redirect("/dashboard/settings/security?error=code_cooldown");
  if (!(await consumeAuthMailBudget())) redirect("/dashboard/settings/security?error=rate_limited");
  const challenge = await createPasswordSetupChallenge({ userId: current.user.id, sessionId: current.session.id, emailNorm, ipHash: identity.ipHash });
  try {
    await sendAuthEmail({ userId: current.user.id, to: current.user.email, subject: "Confirm your Oweline password setup", template: "password_setup", html: `<p>Your password setup code is <strong>${challenge.code}</strong>.</p><p>It expires in 10 minutes. If you did not request this, ignore this email.</p>`, text: `Your Oweline password setup code is ${challenge.code}. It expires in 10 minutes. If you did not request this, ignore this email.` });
  } catch {
    redirect("/dashboard/settings/security?error=code_send_failed");
  }
  (await cookies()).set(PASSWORD_SETUP_COOKIE, challenge.proof, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/dashboard/settings/security", maxAge: 600 });
  redirect("/dashboard/settings/security?passwordCode=sent");
}

export async function changePasswordAction(formData: FormData) {
  const current = await requireRecentStepUp();
  const limit = await consumeRateLimit("password-change:user", current.user.id, RATE_LIMITS.mfaUser, { failClosed: true });
  if (!limit.allowed) redirect("/dashboard/settings/security?error=rate_limited");
  const currentPassword = String(formData.get("currentPassword") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirmPassword") ?? "");
  if (current.user.passwordHash && !(await verifyPassword(currentPassword, current.user.passwordHash))) {
    redirect("/dashboard/settings/security?error=invalid_password");
  }
  if (password.length < 12 || password.length > 128) redirect("/dashboard/settings/security?error=weak_password");
  if (password !== confirm) redirect("/dashboard/settings/security?error=password_mismatch");
  if (!current.user.passwordHash) {
    const proof = (await cookies()).get(PASSWORD_SETUP_COOKIE)?.value ?? "";
    if (!(await verifyPasswordSetupCode({ userId: current.user.id, sessionId: current.session.id, emailNorm: normalizeEmail(current.user.email), proof, code: String(formData.get("passwordSetupCode") ?? "") }))) redirect("/dashboard/settings/security?error=password_setup_code");
    (await cookies()).delete(PASSWORD_SETUP_COOKIE);
  }
  const [changed] = await db.update(users).set({
    passwordHash: await hashPassword(password),
    passwordChangedAt: new Date(),
  }).where(and(
    eq(users.id, current.user.id),
    current.user.passwordHash ? eq(users.passwordHash, current.user.passwordHash) : isNull(users.passwordHash),
  )).returning({ id: users.id });
  if (!changed) redirect("/dashboard/settings/security?error=invalid_password");
  await revokeAllSessions(current.user.id);
  await recordSecurityEvent({ type: "password.changed", userId: current.user.id, metadata: { firstPassword: !current.user.passwordHash, allSessionsRevoked: true } });
  redirect("/login?passwordChanged=1");
}

export async function revokeAllSessionsAction() {
  const current = await requireCurrentUser();
  await revokeAllSessions(current.user.id);
  await recordSecurityEvent({ type: "session.revoked", userId: current.user.id, metadata: { all: true } });
  redirect("/login?signedOutAll=1");
}

export async function deleteAccountAction(formData: FormData) {
  const current = await requireRecentStepUp();
  if (isProtectedAdminPlan(current.user.role)) {
    await recordSecurityEvent({ type: "billing.admin_plan_protected", userId: current.user.id, metadata: { action: "delete_account" } });
    redirect("/dashboard/settings/security?error=admin_account_protected");
  }
  const password = String(formData.get("password") ?? "");
  const confirmation = String(formData.get("confirmation") ?? "");
  if (!current.user.passwordHash) {
    redirect("/dashboard/settings/security?error=set_password_first");
  }
  if (!(await verifyPassword(password, current.user.passwordHash))) {
    redirect("/dashboard/settings/security?error=invalid_password");
  }
  if (confirmation !== "DELETE") {
    redirect("/dashboard/settings/security?error=delete_confirmation");
  }
  const [billing] = await db
    .select({ status: plansBilling.status, subscriptionId: plansBilling.stripeSubscriptionId })
    .from(plansBilling)
    .where(eq(plansBilling.userId, current.user.id))
    .limit(1);
  if (billing?.subscriptionId && !["canceled", "incomplete_expired"].includes(billing.status ?? "")) {
    redirect("/dashboard/settings/security?error=active_subscription");
  }
  const orgId = await getOwnerOrgId(current.user.id);
  if (orgId) {
    const mailboxes = await db.select({ id: mailboxConnections.id }).from(mailboxConnections)
      .where(eq(mailboxConnections.orgId, orgId));
    for (const mailbox of mailboxes) {
      await disconnectGmailConnection({ orgId, connectionId: mailbox.id });
    }
  }
  await recordSecurityEvent({ type: "session.revoked", userId: current.user.id, metadata: { accountDeleted: true } });
  await revokeAllSessions(current.user.id);
  await db.delete(users).where(eq(users.id, current.user.id));
  redirect("/?accountDeleted=1");
}


const SIGNUP_TICKET_COOKIE = "cr_signup_ticket";
/** Small denylist: long passwords are still rejected when they are obvious. */
function isCommonWeakPassword(password: string): boolean {
  const normalized = password.toLowerCase();
  return [
    "password1234",
    "passwordpassword",
    "123456789012",
    "qwertyuiop12",
    "letmein12345",
    "oweline12345",
    "changeme1234",
  ].includes(normalized);
}

export async function requestSignupCodeAction(formData: FormData) {
  await getReadyDb();
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  if (!isPlausibleEmail(email)) redirect("/signup?error=invalid_email");
  const identity = await getRequestIdentity();
  const signupAction = formData.get("turnstileAction") === "signup_resend" ? "signup_resend" : "signup";
  const turnstileOk = await verifyTurnstile(
    String(formData.get("cf-turnstile-response") ?? ""),
    signupAction,
    { ip: identity.ip ?? undefined },
  );
  if (!turnstileOk) redirect("/signup?error=turnstile");

  const checks = await Promise.all([
    consumeRateLimit("signup:ip", identity.ip, RATE_LIMITS.signupIp, { failClosed: true }),
    consumeRateLimit("signup:global", "all", RATE_LIMITS.signupGlobal, { failClosed: true }),
    consumeRateLimit("signup:email", email, RATE_LIMITS.signupEmail, { failClosed: true }),
  ]);
  if (checks.some((result) => !result.allowed)) redirect("/signup?error=rate_limited");

  const last = await latestChallengeAt(email, "signup");
  if (last && Date.now() - last.getTime() < OTP_RESEND_COOLDOWN_MS) redirect("/signup?error=cooldown");
  if (!(await consumeAuthMailBudget())) redirect("/signup?error=mail_busy");

  const { id, code } = await createEmailChallenge({ purpose: "signup", emailNorm: email, ipHash: identity.ipHash });
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);

  const cookieStore = await cookies();
  cookieStore.set("cr_auth_email", email, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 10 * 60,
  });
  const intentPlan = String(formData.get("intentPlan") ?? "");
  const intentCycle = String(formData.get("intentCycle") ?? "");
  if ((intentPlan === "starter" || intentPlan === "growth") && isCycle(intentCycle)) {
    cookieStore.set("cr_billing_intent", signToken({ plan: intentPlan, cycle: intentCycle }, 24 * 60 * 60_000), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 24 * 60 * 60,
    });
  }

  try {
    if (existing) {
      await sendAuthEmail({
        to: email,
        subject: "You already have an Oweline account",
        template: "signup_existing",
        html: "<p>An account already exists for this address. Sign in or reset your password if you need access.</p>",
        text: "An account already exists for this address. Sign in or reset your password if you need access.",
      });
    } else {
      await sendAuthEmail({
        to: email,
        subject: `${code} is your Oweline verification code`,
        template: "signup_code",
        html: `<p>Your Oweline verification code is <strong>${code}</strong>.</p><p>It expires in 10 minutes. If you did not request this, you can ignore this email.</p>`,
        text: `Your Oweline verification code is ${code}. It expires in 10 minutes.`,
      });
    }
  } catch {
    console.error("[auth] signup code delivery failed");
    redirect("/signup?error=mail_failed");
  }
  redirect(`/signup/verify?challenge=${id}`);
}

export async function verifySignupCodeAction(formData: FormData) {
  await getReadyDb();
  const challengeId = String(formData.get("challengeId") ?? "");
  const code = String(formData.get("code") ?? "");
  const identity = await getRequestIdentity();
  const ipLimit = await consumeRateLimit("otp:verify", identity.ip ?? "local", RATE_LIMITS.otpVerifyIp, { failClosed: true });
  if (!ipLimit.allowed) redirect(`/signup/verify?challenge=${challengeId}&error=rate_limited`);

  const verdict = await verifyEmailChallenge({ challengeId, code, purpose: "signup" });
  if (!verdict.ok) redirect(`/signup/verify?challenge=${challengeId}&error=${verdict.reason}`);

  const ticket = signToken(
    { purpose: "signup_complete", challengeId, email: verdict.challenge.emailNorm },
    15 * 60_000,
  );
  (await cookies()).set(SIGNUP_TICKET_COOKIE, ticket, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/signup",
    maxAge: 15 * 60,
  });
  redirect("/signup/complete");
}

export async function completeSignupAction(formData: FormData) {
  await getReadyDb();
  const cookieStore = await cookies();
  const ticket = cookieStore.get(SIGNUP_TICKET_COOKIE)?.value;
  const payload = ticket
    ? verifyToken<{ purpose?: string; challengeId?: string; email?: string }>(ticket)
    : null;
  if (!payload?.challengeId || !payload.email || payload.purpose !== "signup_complete") {
    redirect("/signup?error=ticket");
  }
  const challenge = await findConsumedSignupChallenge(payload.challengeId, payload.email);
  if (!challenge) redirect("/signup?error=ticket");

  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");
  const brandName = String(formData.get("brandName") ?? "").trim();
  const invoiceVolumeBracket = String(formData.get("invoiceVolumeBracket") ?? "");
  const invoicingPlatform = String(formData.get("invoicingPlatform") ?? "");
  const acceptedTerms = formData.get("acceptTerms") === "on";
  const submittedLegalSet = String(formData.get("legalSetVersion") ?? "");
  const locale = String(formData.get("locale") ?? "en") === "zh" ? "zh" : "en";

  if (!isLegalReady()) redirect("/signup/complete?error=signup_unavailable");
  if (password.length < 12 || password.length > 128) redirect("/signup/complete?error=weak_password");
  if (isCommonWeakPassword(password)) redirect("/signup/complete?error=common_password");
  if (password !== confirmPassword) redirect("/signup/complete?error=password_mismatch");
  if (!brandName) redirect("/signup/complete?error=missing_brand");
  if (!acceptedTerms) redirect("/signup/complete?error=terms_required");
  if (submittedLegalSet !== LEGAL_SET_VERSION) redirect("/signup/complete?error=legal_stale");

  const email = payload.email;
  const abuseKey = abuseKeyForEmail(email);
  const [priorAbuse] = await db.select({ id: trialLedger.id }).from(trialLedger).where(eq(trialLedger.abuseKey, abuseKey)).limit(1);
  const [priorEmail] = await db
    .select({ id: trialLedger.id })
    .from(trialLedger)
    .where(eq(trialLedger.emailNormalized, email))
    .limit(1);
  const priorTrial = priorAbuse ?? priorEmail;
  const identity = await getRequestIdentity();
  const attribution = await getSignupAttribution();
  const verifiedAt = new Date();

  let userId: string;
  let organizationId: string;
  try {
    await db.transaction(async (tx) => {
      const [user] = await tx.insert(users).values({
        email,
        emailNormalized: email,
        name: brandName,
        passwordHash: await hashPassword(password),
        emailVerifiedAt: verifiedAt,
        signupSource: "email_code",
        signupReferrerDomain: await await readSignupReferrerCookie(cookieStore),
        signupCountry: attribution.country,
      }).returning({ id: users.id });
      const [org] = await tx.insert(orgs).values({
        ownerUserId: user.id,
        name: brandName,
        brandName,
        replyToEmail: email,
        replyToVerifiedAt: verifiedAt,
        invoiceVolumeBracket: invoiceVolumeBracket || null,
        invoicingPlatform: invoicingPlatform || null,
        sendingStatus: "active",
      }).returning({ id: orgs.id });
      const trialRow = newTrialRow();
      await tx.insert(plansBilling).values({
        userId: user.id,
        ...(priorTrial ? { plan: "read_only", status: "read_only" as const } : trialRow),
      });
      if (!priorTrial) {
        // The trial is an entitlement window, not just a plan value: it has a
        // start and an end, and it is retired the moment a payment lands.
        await tx.insert(entitlementSegments).values({
          userId: user.id,
          tier: "trial",
          cycle: null,
          validFrom: new Date(),
          validUntil: trialRow.trialEndsAt,
          source: "trial",
        });
      }
      await tx.insert(stripeConnections).values({ orgId: org.id, status: "disconnected" });
      if (priorTrial) {
        await tx.update(trialLedger).set({ userId: user.id, orgId: org.id, abuseKey }).where(eq(trialLedger.id, priorTrial.id));
      } else {
        await tx.insert(trialLedger).values({ userId: user.id, orgId: org.id, emailNormalized: email, abuseKey });
        await insertReceivablesEvent(tx, { event: "trial_started", orgId: org.id, dedupeKey: "first" });
      }
      await tx.insert(userConsents).values([
        { userId: user.id, document: "terms", version: TERMS_VERSION },
        { userId: user.id, document: "privacy", version: TERMS_VERSION },
      ]);
      await tx.insert(legalSets).values(currentLegalSetValues()).onConflictDoNothing();
      await tx.insert(userLegalAcceptances).values({
        userId: user.id,
        legalSetVersion: LEGAL_SET_VERSION,
        termsAcceptedAt: verifiedAt,
        privacyAcknowledgedAt: verifiedAt,
        method: "email_signup",
        locale,
        docHashes: legalDocHashes(),
        ipHash: identity.ipHash,
        uaHash: identity.userAgentHash,
      }).onConflictDoNothing();
      userId = user.id;
      organizationId = org.id;
    });
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error
      ? String(error.code)
      : "unknown";
    console.error(`[auth] signup transaction failed (${code})`);
    redirect("/signup/complete?error=signup_unavailable");
  }

  await attachChallengeToUser(challenge.id, userId!);
  await recordReceivablesEvent({ event: "signup_completed", orgId: organizationId!, dedupeKey: "first" });
  await ensureDefaultRules(organizationId!);
  await recordSecurityEvent({
    type: "signup.created",
    userId: userId!,
    orgId: organizationId!,
    ipHash: identity.ipHash,
    userAgentHash: identity.userAgentHash,
    metadata: { method: "email_code", trial: !priorTrial },
  });
  cookieStore.delete(SIGNUP_TICKET_COOKIE);
  const preauthToken = createPreauthToken(userId!);
  await signIn("credentials", { preauthToken, redirectTo: "/dashboard" });
}

/** Completes Google signup without creating any user until Terms are accepted. */
export async function completeGoogleSignupAction(formData: FormData) {
  await getReadyDb();
  const cookieStore = await cookies();
  const pending = await getPendingOAuth();
  if (!pending || pending.kind !== "signup") redirect("/login?error=google_pending");

  const brandName = String(formData.get("brandName") ?? "").trim();
  const invoiceVolumeBracket = String(formData.get("invoiceVolumeBracket") ?? "").trim();
  const invoicingPlatform = String(formData.get("invoicingPlatform") ?? "").trim();
  const acceptedTerms = formData.get("acceptTerms") === "on";
  const submittedLegalSet = String(formData.get("legalSetVersion") ?? "");
  const locale = String(formData.get("locale") ?? "en") === "zh" ? "zh" : "en";

  if (!isLegalReady()) redirect("/signup/complete?oauth=1&error=signup_unavailable");
  if (!brandName) redirect("/signup/complete?oauth=1&error=missing_brand");
  if (brandName.length > 200) redirect("/signup/complete?oauth=1&error=missing_brand");
  if (!acceptedTerms) redirect("/signup/complete?oauth=1&error=terms_required");
  if (submittedLegalSet !== LEGAL_SET_VERSION) redirect("/signup/complete?oauth=1&error=legal_stale");

  const identity = await getRequestIdentity();
  const attribution = await getSignupAttribution();
  const referrerFromCookie = await readSignupReferrerCookie(cookieStore);
  let created: Awaited<ReturnType<typeof createAccountWorkspace>>;
  try {
    created = await createAccountWorkspace({
      email: pending.email,
      brandName,
      invoiceVolumeBracket,
      invoicingPlatform,
      displayName: pending.name ?? null,
      googleAccount: {
        providerAccountId: pending.providerAccountId,
        scope: pending.scope ?? "openid email profile",
      },
      legal: {
        method: "google_signup",
        locale,
        ipHash: identity.ipHash,
        uaHash: identity.userAgentHash,
      },
      attribution: {
        source: "google",
        referrerDomain: referrerFromCookie,
        country: attribution.country,
      },
    });
  } catch {
    redirect("/signup/complete?oauth=1&error=signup_unavailable");
  }

  await recordSecurityEvent({
    type: "signup.created",
    userId: created.userId,
    orgId: created.orgId,
    ipHash: identity.ipHash,
    userAgentHash: identity.userAgentHash,
    metadata: { method: "google", trial: !created.hadPriorTrial },
  });
  await recordReceivablesEvent({ event: "signup_completed", orgId: created.orgId, dedupeKey: "first" });
  const preauthToken = createPreauthToken(created.userId);
  await signIn("credentials", { preauthToken, redirectTo: "/dashboard" });
}

export async function requestLoginCodeAction(formData: FormData) {
  await getReadyDb();
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  if (!isPlausibleEmail(email)) redirect("/login/code?error=invalid_email");
  const identity = await getRequestIdentity();
  const loginCodeAction = formData.get("turnstileAction") === "login_resend" ? "login_resend" : "login_code";
  const turnstileOk = await verifyTurnstile(
    String(formData.get("cf-turnstile-response") ?? ""),
    loginCodeAction,
    { ip: identity.ip ?? undefined },
  );
  if (!turnstileOk) redirect("/login/code?error=turnstile");

  const checks = await Promise.all([
    consumeRateLimit("login:code:email", email, RATE_LIMITS.loginCodeEmail, { failClosed: true }),
    consumeRateLimit("login:code:ip", identity.ip ?? "local", RATE_LIMITS.loginCodeIp, { failClosed: true }),
  ]);
  if (checks.some((result) => !result.allowed)) redirect("/login/code?error=rate_limited");

  const last = await latestChallengeAt(email, "login");
  if (last && Date.now() - last.getTime() < OTP_RESEND_COOLDOWN_MS) redirect("/login/code?error=cooldown");
  if (!(await consumeAuthMailBudget())) redirect("/login/code?error=mail_busy");

  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  const { id, code } = await createEmailChallenge({
    purpose: "login",
    emailNorm: email,
    userId: user?.id ?? null,
    ipHash: identity.ipHash,
  });
  (await cookies()).set("cr_auth_email", email, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 10 * 60,
  });

  try {
    if (user) {
      await sendAuthEmail({
        to: email,
        subject: `${code} is your Oweline sign-in code`,
        template: "login_code",
        html: `<p>Your Oweline sign-in code is <strong>${code}</strong>.</p><p>It expires in 10 minutes. If you did not request this, change your password.</p>`,
        text: `Your Oweline sign-in code is ${code}. It expires in 10 minutes.`,
      });
    } else {
      await sendAuthEmail({
        to: email,
        subject: "No Oweline account found",
        template: "login_no_account",
        html: "<p>We could not find an Oweline account for this address. You can create one from the sign-up page.</p>",
        text: "We could not find an Oweline account for this address. You can create one from the sign-up page.",
      });
    }
  } catch {
    console.error("[auth] login code delivery failed");
    redirect("/login/code?error=mail_failed");
  }
  redirect(`/login/code/verify?challenge=${id}`);
}

export async function verifyLoginCodeAction(formData: FormData) {
  await getReadyDb();
  const challengeId = String(formData.get("challengeId") ?? "");
  const code = String(formData.get("code") ?? "");
  const identity = await getRequestIdentity();
  const ipLimit = await consumeRateLimit("otp:verify", identity.ip ?? "local", RATE_LIMITS.otpVerifyIp, { failClosed: true });
  if (!ipLimit.allowed) redirect(`/login/code/verify?challenge=${challengeId}&error=rate_limited`);

  const verdict = await verifyEmailChallenge({ challengeId, code, purpose: "login" });
  if (!verdict.ok) redirect(`/login/code/verify?challenge=${challengeId}&error=${verdict.reason}`);

  const [user] = await db.select().from(users).where(eq(users.email, verdict.challenge.emailNorm)).limit(1);
  if (!user) redirect(`/login/code/verify?challenge=${challengeId}&error=invalid`);

  if (!user.emailVerifiedAt) {
    const verifiedAt = new Date();
    await db.update(users).set({ emailVerifiedAt: verifiedAt }).where(eq(users.id, user.id));
    await db.update(orgs)
      .set({ replyToVerifiedAt: verifiedAt })
      .where(and(eq(orgs.ownerUserId, user.id), eq(orgs.replyToEmail, user.emailNormalized)));
  }

  const [mfa] = await db.select({ enabledAt: userMfa.enabledAt }).from(userMfa).where(eq(userMfa.userId, user.id)).limit(1);
  await recordSecurityEvent({
    type: "login.success",
    userId: user.id,
    ipHash: identity.ipHash,
    userAgentHash: identity.userAgentHash,
    metadata: { method: "email_code", mfa: Boolean(mfa?.enabledAt) },
  });

  if (mfa?.enabledAt) {
    const challenge = await createLoginChallenge(user.id);
    (await cookies()).set("cr_mfa_challenge", challenge, {
      httpOnly: true,
      path: "/",
      maxAge: 300,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });
    redirect("/login/mfa");
  }

  const preauthToken = createPreauthToken(user.id);
  await signIn("credentials", { preauthToken, redirectTo: "/dashboard" });
}
/** Gate confirmation: records the current legal set with method "gate". */
export async function acceptLegalSetAction(formData: FormData) {
  await getReadyDb();
  const current = await requireCurrentUser();
  if (formData.get("acceptLegal") !== "on") redirect("/legal/accept?error=required");
  const locale = String(formData.get("locale") ?? "en") === "zh" ? "zh" : "en";
  const identity = await getRequestIdentity();
  const now = new Date();
  await recordLegalAcceptance({
    userId: current.user.id!,
    method: "gate",
    locale,
    termsAcceptedAt: now,
    privacyAcknowledgedAt: now,
    ipHash: identity.ipHash,
    uaHash: identity.userAgentHash,
  });
  redirect("/dashboard");
}

export async function signOutAction() {
  const current = await getCurrentUser();
  if (current) await revokeSession(current.session.id);
  await signOut({ redirectTo: "/" });
}

/** Request a one-hour reset link. Always returns the same response to avoid account enumeration. */
export async function requestPasswordResetAction(formData: FormData) {
  await getReadyDb();
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  if (!email) redirect("/forgot-password?error=email");
  const identity = await getRequestIdentity();
  const turnstileOk = await verifyTurnstile(
    String(formData.get("cf-turnstile-response") ?? ""),
    "reset",
    { ip: identity.ip ?? undefined },
  );
  if (!turnstileOk) redirect("/forgot-password?error=turnstile");
  const emailLimit = await consumeRateLimit("password-reset:email", email, RATE_LIMITS.passwordResetEmail, { failClosed: true });
  const ipLimit = await consumeRateLimit("password-reset:ip", identity.ip, RATE_LIMITS.passwordResetIp, { failClosed: true });
  if (!emailLimit.allowed || !ipLimit.allowed) {
    redirect("/forgot-password?sent=1");
  }

  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (user) {
    if (!(await consumeAuthMailBudget())) redirect("/forgot-password?error=mail_busy");
    const token = await createAuthToken(user.id, "password_reset", RESET_TOKEN_TTL_MS);
    const url = `${getAppUrl()}/reset-password?token=${encodeURIComponent(token)}`;
    try {
      await sendAuthEmail({
        userId: user.id,
        to: email,
        subject: "Reset your Oweline password",
        template: "password_reset",
        html: `<p>Use the link below to reset your Oweline password. It expires in 1 hour.</p><p><a href="${url}">Reset password</a></p>`,
        text: `Reset your Oweline password: ${url}`,
      });
    } catch {
      console.error("[auth] password reset delivery failed");
    }
  }
  await recordSecurityEvent({ type: "password.reset.requested", userId: user?.id, ipHash: identity.ipHash, userAgentHash: identity.userAgentHash });
  redirect("/forgot-password?sent=1");
}

export async function resetPasswordAction(formData: FormData) {
  await getReadyDb();
  const token = String(formData.get("token") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirmPassword") ?? "");
  if (!token) redirect("/forgot-password?error=invalid");
  if (password.length < 12 || password.length > 128) redirect(`/reset-password?token=${encodeURIComponent(token)}&error=weak`);
  if (password !== confirm) redirect(`/reset-password?token=${encodeURIComponent(token)}&error=mismatch`);

  const record = await consumeAuthToken(token, "password_reset");
  if (!record) redirect("/forgot-password?error=invalid");
  const resetAt = new Date();
  const [resetUser] = await db.update(users).set({
    passwordHash: await hashPassword(password),
    passwordChangedAt: resetAt,
    emailVerifiedAt: resetAt,
  }).where(eq(users.id, record.userId)).returning({ email: users.emailNormalized });
  if (resetUser) {
    await db.update(orgs).set({
      replyToVerifiedAt: resetAt,
    }).where(and(
      eq(orgs.ownerUserId, record.userId),
      eq(orgs.replyToEmail, resetUser.email),
    ));
  }
  await revokeAllSessions(record.userId);
  await recordSecurityEvent({ type: "password.reset.completed", userId: record.userId });
  redirect("/login?reset=1");
}

async function requireOrgCapability(action: AccessAction = "manageRules") {
  await requireVerifiedUser();
  const { org } = await requireOrg();
  const [tier, decision] = await Promise.all([
    getUserTier(org.ownerUserId),
    checkOrgAccess(org.id, action),
  ]);
  if (isReadOnly(tier)) redirect("/dashboard/billing?error=readonly");
  if (!decision.allowed) redirect(`/dashboard/billing?error=entitlement&action=${action}&reason=${decision.reason ?? "feature"}`);
  return org;
}

type ParsedConditions =
  | { ok: true; conditions: RuleConditions }
  | { ok: false; reason: string };

/**
 * Parses Growth segmentation inputs. Amounts are entered in dollars by the UI
 * and stored as integer cents; any malformed input fails closed.
 */
function parseRuleConditions(formData: FormData, prefix: string): ParsedConditions {
  const read = (field: string) => String(formData.get(`${prefix}${field}`) ?? "").trim();
  const minRaw = read("minAmount");
  const maxRaw = read("maxAmount");
  const scope = read("customerScope") || "any";
  const metadataKey = read("metadataKey") || null;
  const metadataValue = read("metadataValue") || null;

  const toCents = (raw: string): number | null => {
    if (!raw) return null;
    const value = Number(raw);
    return Number.isFinite(value) ? Math.round(value * 100) : Number.NaN;
  };
  const minAmountCents = toCents(minRaw);
  const maxAmountCents = toCents(maxRaw);
  if (Number.isNaN(minAmountCents) || Number.isNaN(maxAmountCents)) {
    return { ok: false, reason: "invalid_amount" };
  }

  const conditions: RuleConditions = {
    minAmountCents,
    maxAmountCents,
    customerScope: scope as RuleConditions["customerScope"],
    metadataKey,
    metadataValue,
  };
  const validation = validateRuleConditions(conditions);
  if (!validation.ok) return { ok: false, reason: validation.reason };
  return { ok: true, conditions };
}

export async function simulateConnectAction() {
  if (!isLocalMockDeveloperMode()) redirect("/dashboard/settings/connections?error=mock_only");
  await requireOrgCapability("connect");
  const { org } = await requireOrg();
  const simulated = await simulateConnect(org.id);
  if (!simulated.ok) {
    redirect(`/dashboard/settings/connections?error=simulate_${simulated.reason}`);
  }
  const [conn] = await db
    .select()
    .from(stripeConnections)
    .where(and(
      eq(stripeConnections.id, simulated.connectionId),
      eq(stripeConnections.orgId, org.id),
    ))
    .limit(1);
  if (!conn) redirect("/dashboard/settings/connections?error=not_connected");
  const provider = await getProviderForConnection(conn);
  await provider.reconcile(conn.id);
  const token = await runHealthCheck(org.id);
  revalidatePath("/dashboard/settings/connections");
  revalidatePath("/dashboard");
  redirect(`/audit/report/${token}`);
}

export async function disconnectAction(formData: FormData) {
  await requireRecentStepUp();
  await requireOrgCapability("disconnect");
  const { org, conn } = await requireOrg();
  const connectionId = String(formData.get("connectionId") ?? "") || conn?.id;
  if (!connectionId) return;
  const [target] = await db
    .select()
    .from(stripeConnections)
    .where(and(eq(stripeConnections.id, connectionId), eq(stripeConnections.orgId, org.id)))
    .limit(1);
  if (!target) return;
  await db.insert(stripeAuthorizations).values({
    orgId: org.id,
    connectionId: target.id,
    event: "disconnect",
    legalSetVersion: LEGAL_SET_VERSION,
    ipHash: (await getRequestIdentity()).ipHash,
    revokedBy: (await getCurrentUser())?.user.id ?? null,
  });
  if (isMockStripeMode() && !isByoConnection(target.scope)) {
    if (!isLocalMockDeveloperMode()) redirect("/dashboard/settings/connections?error=mock_only");
    await simulateDisconnect(target.id);
  } else {
    // Live disconnect is local and explicit: revoke our stored grant and keep
    // the Stripe account untouched. The user can reconnect at any time.
    await db
      .update(stripeConnections)
      .set({
        status: "disconnected",
        // Retain tenant ownership and reuse this connection on reauthorization.
        accessTokenEncrypted: null,
        webhookSecretEncrypted: null,
        scope: null,
        lastSyncAt: null,
        syncStatus: null,
        syncDetails: null,
        syncAttemptedAt: null,
      })
      .where(and(eq(stripeConnections.id, target.id), eq(stripeConnections.orgId, org.id)));
  }
  revalidatePath("/dashboard/settings/connections");
  revalidatePath("/dashboard");
}

/**
 * BYO-Key connect: the customer pastes a read-only restricted key created in
 * their own Stripe Dashboard. The key is validated against Stripe before it is
 * stored, encrypted with AES-256-GCM bound to this organization.
 */
export async function connectByoKeyAction(formData: FormData) {
  const currentUser = await requireRecentStepUp();
  await requireVerifiedUser();
  await requireOrgCapability("connect");
  const { org } = await requireOrg();
  const identity = await getRequestIdentity();

  const apiKey = String(formData.get("apiKey") ?? "").trim();
  const webhookSecret = String(formData.get("webhookSecret") ?? "").trim();
  const label = String(formData.get("label") ?? "").trim();

  const validation = validateByoKey(apiKey, { expectedLivemode: expectedStripeLivemode() });
  if (!validation.ok) redirect(`/dashboard/settings/connections?error=byo_${validation.reason}`);

  // Live keys require an explicit server-side confirmation; UI hiding is not authorization.
  const isLiveKey = apiKey.startsWith("rk_live_");
  if (isLiveKey && formData.get("stripeLiveConfirm") !== "on") {
    redirect("/dashboard/settings/connections?error=byo_live_confirm");
  }

  const probe = await probeRestrictedKey(apiKey);
  if (!probe.ok) redirect(`/dashboard/settings/connections?error=byo_${probe.reason}`);

  const tier = await getUserTier(org.ownerUserId);
  const saved = await saveByoConnection({
    orgId: org.id,
    apiKey,
    webhookSecret: webhookSecret || undefined,
    accountId: probe.accountId,
    label,
    maxConnections: tier.maxStripeConnections,
  });
  if (!saved.ok) redirect(`/dashboard/settings/connections?error=byo_${saved.reason}`);
  await recordReceivablesEvent({ event: "stripe_connected", orgId: org.id, dedupeKey: "first" });

  await db.insert(stripeAuthorizations).values({
    orgId: org.id,
    connectionId: saved.connectionId,
    event: "connect",
    keyLast4: apiKey.slice(-4),
    statementVersion: STATEMENT_VERSION,
    legalSetVersion: LEGAL_SET_VERSION,
    stepUpAt: new Date(),
    ipHash: identity.ipHash,
    createdBy: currentUser.user.id,
  });

  const [conn] = await db
    .select()
    .from(stripeConnections)
    .where(and(
      eq(stripeConnections.id, saved.connectionId),
      eq(stripeConnections.orgId, org.id),
    ))
    .limit(1);
  let firstSyncFailed = false;
  if (conn?.status === "active") {
    try {
      const provider = await getProviderForConnection(conn);
      const result = await provider.reconcile(conn.id);
      firstSyncFailed = result.syncStatus === "partial" || result.syncStatus === "permission_limited";
    } catch {
      // Connection is stored and will be retried by the reconcile cron; the
      // first sync failing must not silently look like a successful link.
      await recordSecurityEvent({
        type: "stripe.byo_first_sync_failed",
        userId: currentUser.user.id,
        orgId: org.id,
      });
      firstSyncFailed = true;
    }
  }

  revalidatePath("/dashboard/settings/connections");
  revalidatePath("/dashboard");
  if (workbenchEnabled(org.id) && !firstSyncFailed && !requiresWebhookSecret(webhookSecret)) {
    redirect("/dashboard/receivables");
  }
  redirect(
    firstSyncFailed
      ? "/dashboard/settings/connections?connected=1&warning=first_sync_failed"
      : requiresWebhookSecret(webhookSecret)
        ? "/dashboard/settings/connections?connected=1&warning=webhook_missing"
        : "/dashboard/settings/connections?connected=1",
  );
}

export async function runReconcileAction() {
  await requireOrgCapability("manageRules");
  const { conn } = await requireOrg();
  if (!conn || conn.status !== "active" || !conn.stripeAccountId) {
    redirect("/dashboard/settings/connections?error=not_connected");
  }
  let synced = 0;
  let syncIssue: "failed" | "partial" | "permission_limited" | undefined;
  try {
    const provider = await getProviderForConnection(conn);
    const result = await provider.reconcile(conn.id);
    synced = result.synced;
    if (result.syncStatus === "partial" || result.syncStatus === "permission_limited") syncIssue = result.syncStatus;
  } catch {
    syncIssue = "failed";
  }
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/settings/connections");
  redirect(syncIssue ? `/dashboard?sync=${syncIssue}` : `/dashboard?synced=${synced}`);
}

export async function simulateEventAction(formData: FormData) {
  if (!isLocalMockDeveloperMode()) redirect("/dashboard/settings?error=mock_only");
  await requireOrgCapability("runDunning");
  const { org } = await requireOrg();
  const kind = (formData.get("kind") as "payment_failed" | "invoice_paid") ?? "payment_failed";
  const event = await buildSimulatedEvent(kind, org.id);
  if (event) await handleStripeEvent(event);
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/invoices");
  revalidatePath("/dashboard/approvals");
}

export async function runDunningNowAction() {
  const org = await requireOrgCapability("runDunning");
  await runDunningCycle(org.id);
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/approvals");
  revalidatePath("/dashboard/outbox");
}

export async function approveEventAction(formData: FormData) {
  await requireRecentStepUp();
  if (!businessSendEnabled()) redirect(`/dashboard/approvals?error=${BUSINESS_SENDING_DISABLED}`);
  const org = await requireOrgCapability("approve");
  const currentUser = await requireCurrentUser();
  const id = formData.get("eventId") as string;
  if (!id || !(await isEventOwnedByOrg(id, org.id))) return;
  const hash = String(formData.get("reviewedHash") ?? "");
  if (!/^[a-f0-9]{64}$/.test(hash)) return;
  await approveAndSend(id, currentUser.user.id, hash);
  revalidatePath("/dashboard/approvals");
  revalidatePath("/dashboard/outbox");
}

/** Batch-approve every awaiting event of one tone (anti-pileup; pause checks still run per event). */
export async function batchApproveAction(formData: FormData) {
  await requireRecentStepUp();
  if (!businessSendEnabled()) redirect(`/dashboard/approvals?error=${BUSINESS_SENDING_DISABLED}`);
  const org = await requireOrgCapability("approve");
  const currentUser = await requireCurrentUser();
  const tone = String(formData.get("tone") ?? "");
  const { selectedApprovalIds } = await import("@/lib/dunning/business-safety");
  const eventIds = selectedApprovalIds(formData.getAll("eventId"));
  if (!tone || eventIds.length === 0) return;
  const rows = await db
    .select({ id: dunningEvents.id })
    .from(dunningEvents)
    .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
    .where(and(eq(dunningRules.orgId, org.id), eq(dunningRules.tone, tone), eq(dunningEvents.status, "awaiting_approval"), inArray(dunningEvents.id, eventIds)))
    .limit(50);
  for (const r of rows) {
    const hash = String(formData.get(`reviewedHash:${r.id}`) ?? "");
    if (/^[a-f0-9]{64}$/.test(hash)) await approveAndSend(r.id, currentUser.user.id, hash);
  }
  revalidatePath("/dashboard/approvals");
  revalidatePath("/dashboard/outbox");
}

export async function skipEventAction(formData: FormData) {
  await requireRecentStepUp();
  const org = await requireOrgCapability("approve");
  const id = formData.get("eventId") as string;
  if (!id || !(await isEventOwnedByOrg(id, org.id))) return;
  await skipEvent(id);
  revalidatePath("/dashboard/approvals");
}

export async function saveRulesAction(formData: FormData) {
  const org = await requireOrgCapability("manageRules");
  const rules = await db.select().from(dunningRules).where(eq(dunningRules.orgId, org.id)).orderBy(dunningRules.offsetDays);
  const tier = await getUserTier(org.ownerUserId);
  const enabledByCategory = new Map<string, number>();
  for (const r of rules) {
    const p = (s: string) => formData.get(`rule_${r.id}_${s}`);
    // The cap is a guardrail on ENABLED steps, not on stored rows.
    const enabledCount = enabledByCategory.get(r.category) ?? 0;
    const wantsEnabled = formData.get(`rule_${r.id}_enabled`) === "on";
    const enabled = wantsEnabled && enabledCount < tier.maxRulesPerCategory;
    if (enabled) enabledByCategory.set(r.category, enabledCount + 1);
    const requestedTone = String(p("tone") ?? r.tone);
    const tone = ["friendly", "firm", "final"].includes(requestedTone) ? requestedTone : r.tone;
    const recipients = String(p("recipients") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter((value) => value === "billing" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value))
      .slice(0, 20);
    // Segmentation is a server-side capability, never a trusted form field.
    const parsedConditions = parseRuleConditions(formData, `rule_${r.id}_`);
    const conditions = tier.ruleConditions && parsedConditions.ok
      ? parsedConditions.conditions
      : {
          minAmountCents: r.minAmountCents,
          maxAmountCents: r.maxAmountCents,
          customerScope: (r.customerScope ?? "any") as RuleConditions["customerScope"],
          metadataKey: r.metadataKey,
          metadataValue: r.metadataValue,
        };
    await db
      .update(dunningRules)
      // Approval ownership is intentionally NOT writable through the generic
      // rules form. It changes only through the evidence-gated delegation path.
      .set({
        enabled,
        tone,
        recipients: recipients.length ? Array.from(new Set(recipients)) : ["billing"],
        minAmountCents: conditions.minAmountCents,
        maxAmountCents: conditions.maxAmountCents,
        customerScope: conditions.customerScope,
        metadataKey: conditions.metadataKey,
        metadataValue: conditions.metadataValue,
        version: sql`${dunningRules.version} + 1`,
      })
      .where(eq(dunningRules.id, r.id));
  }
  revalidatePath("/dashboard/rules");
}

/** Add one custom cadence step; the tier cap is enforced by the shared access layer. */
export async function createRuleAction(formData: FormData) {
  const org = await requireOrgCapability("manageRules");
  const category = String(formData.get("category") ?? "");
  const trigger = String(formData.get("trigger") ?? "after_failure");
  const rawOffset = Number.parseInt(String(formData.get("offsetDays") ?? ""), 10);
  const tone = String(formData.get("tone") ?? "friendly");
  const categories = ["invoice_unpaid", "soft", "expired", "hard"] as const;
  if (!categories.includes(category as (typeof categories)[number])) return;
  if (trigger !== "after_failure" && trigger !== "before_due") return;
  if (!Number.isInteger(rawOffset)) return;
  // The form always collects a positive "N days". The stored sign encodes the
  // trigger, so a before-due rule can never be mistaken for an overdue one.
  const offsetDays = trigger === "before_due" ? -rawOffset : rawOffset;
  if (trigger === "before_due" && (rawOffset < 1 || rawOffset > 180)) return;
  if (trigger === "after_failure" && (rawOffset < 0 || rawOffset > 180)) return;
  if (!["friendly", "firm", "final"].includes(tone)) return;

  const parsed = parseRuleConditions(formData, "");
  if (!parsed.ok) redirect("/dashboard/rules?error=invalid_conditions");

  const tier = await getUserTier(org.ownerUserId);
  if (hasRuleConditions(parsed.conditions) && !tier.ruleConditions) {
    redirect("/dashboard/billing?error=entitlement&action=ruleConditions&reason=feature");
  }

  const decision = await checkOrgAccess(org.id, "createRule", { category });
  if (!decision.allowed) {
    redirect(`/dashboard/billing?error=entitlement&action=manageRules&reason=${decision.reason ?? "feature"}`);
  }

  await db
    .insert(dunningRules)
    .values({
      orgId: org.id,
      category: category as (typeof categories)[number],
      offsetDays,
      tone,
      recipients: ["billing"],
      requireApproval: true,
      enabled: true,
      trigger,
      minAmountCents: parsed.conditions.minAmountCents,
      maxAmountCents: parsed.conditions.maxAmountCents,
      customerScope: parsed.conditions.customerScope,
      metadataKey: parsed.conditions.metadataKey,
      metadataValue: parsed.conditions.metadataValue,
    })
    .onConflictDoNothing();
  revalidatePath("/dashboard/rules");
}

/**
 * Idempotent one-click setup: two pre-due reminders (7 and 3 days before due).
 * Never touches existing rules; respects the enabled-rule guardrail.
 */
export async function addPreDueRemindersAction() {
  const org = await requireOrgCapability("manageRules");
  const tier = await getUserTier(org.ownerUserId);
  const enabled = await db
    .select({ id: dunningRules.id })
    .from(dunningRules)
    .where(and(
      eq(dunningRules.orgId, org.id),
      eq(dunningRules.category, "invoice_unpaid"),
      eq(dunningRules.enabled, true),
    ));
  const room = Math.max(0, tier.maxRulesPerCategory - enabled.length);
  if (room === 0) redirect("/dashboard/rules?error=rule_limit");

  for (const daysBefore of [-7, -3].slice(0, room)) {
    await db
      .insert(dunningRules)
      .values({
        orgId: org.id,
        category: "invoice_unpaid",
        offsetDays: daysBefore,
        tone: "friendly",
        recipients: ["billing"],
        requireApproval: true,
        enabled: true,
        trigger: "before_due",
      })
      .onConflictDoNothing();
  }
  revalidatePath("/dashboard/rules");
}

export async function holdEventAction(formData: FormData) {
  const org = await requireOrgCapability("approve");
  const eventId = String(formData.get("eventId") ?? "");
  if (!eventId || !(await isEventOwnedByOrg(eventId, org.id))) return;
  const [ev] = await db.select().from(dunningEvents).where(eq(dunningEvents.id, eventId)).limit(1);
  if (!ev) return;
  const dueDate = new Intl.DateTimeFormat("sv-SE", { timeZone: org.timezone || "UTC", dateStyle: "short" })
    .format(new Date(Date.now() + 7 * 86_400_000));
  await mutateCase({ orgId: org.id, actorId: org.ownerUserId, invoiceId: ev.invoiceId,
    requestKey: `legacy-pause:${eventId}:${dueDate}`, change: { type: "pause_internal", dueDate } });
  revalidatePath("/dashboard/approvals");
}

export async function saveNotificationAction(formData: FormData) {
  const org = await requireOrgCapability("notify");
  const current = await requireCurrentUser();
  const channel = String(formData.get("channel") ?? "email");
  const target = String(formData.get("target") ?? "").trim();
  if (!target || !["email", "telegram", "slack"].includes(channel)) return;
  if (channel === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(target)) return;
  if (channel === "telegram" && !/^-?\d{5,20}$/.test(target)) return;
  if (channel === "slack") {
    const tier = await getUserTier(org.ownerUserId);
    if (!tier.slackNotifications) {
      redirect("/dashboard/billing?error=entitlement&action=slack&reason=feature");
    }
    if (!isAllowedSlackWebhook(target)) redirect("/dashboard/settings?error=slack_invalid");
  }
  const productionLike = process.env.NODE_ENV === "production" || process.env.STRIPE_MODE === "live";
  if (productionLike && channel === "telegram") {
    redirect("/dashboard/settings?error=telegram_binding_required");
  }
  if (productionLike && channel === "email" && normalizeEmail(target) !== current.user.emailNormalized) {
    redirect("/dashboard/settings?error=notification_email_unverified");
  }
  await db.insert(notificationChannels).values({ orgId: org.id, channel, target, enabled: true }).onConflictDoNothing();
  revalidatePath("/dashboard/settings");
}

export async function deleteNotificationAction(formData: FormData) {
  const org = await requireOrgCapability("notify");
  const id = String(formData.get("channelId") ?? "");
  if (!id) return;
  await db.delete(notificationChannels).where(and(
    eq(notificationChannels.id, id),
    eq(notificationChannels.orgId, org.id),
  ));
  revalidatePath("/dashboard/settings");
}

export async function toggleAutoApproveAction(formData: FormData) {
  const org = await requireOrgCapability("autoApprove");
  const category = String(formData.get("category") ?? "");
  const enable = String(formData.get("enable")) === "1";
  const categories = ["invoice_unpaid", "soft", "expired", "hard"] as const;
  if (!categories.includes(category as (typeof categories)[number])) return;
  let resolvedSender: Awaited<ReturnType<typeof resolveSenderIdentity>> | null = null;
  if (enable) {
    if (formData.get("confirmAutomate") !== "on" || formData.get("confirmResponsibility") !== "on") {
      redirect("/dashboard/rules?error=autosend_confirm");
    }
    if (!org.brandName || !org.replyToVerifiedAt) {
      redirect("/dashboard/rules?error=autosend_identity");
    }
    await requireRecentStepUp();
    resolvedSender = await resolveSenderIdentity(org.id, null);
    if (!resolvedSender.ok) redirect("/dashboard/rules?error=autosend_identity");
    const sentRows = await db
      .select({ eventId: dunningEvents.id })
      .from(dunningEvents)
      .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
      .where(and(
        eq(dunningRules.orgId, org.id),
        eq(dunningRules.category, category as (typeof categories)[number]),
        eq(dunningEvents.status, "sent"),
      ));
    const recoveredRows = await db
      .select({ eventId: dunningEvents.id })
      .from(dunningEvents)
      .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
      .innerJoin(invoices, eq(invoices.id, dunningEvents.invoiceId))
      .innerJoin(paymentFailures, eq(paymentFailures.invoiceId, invoices.id))
      .where(and(
        eq(dunningRules.orgId, org.id),
        eq(dunningRules.category, category as (typeof categories)[number]),
        eq(dunningEvents.status, "sent"),
        eq(paymentFailures.resolution, "our_flow"),
      ));
    const sentEventIds = new Set(sentRows.map((row) => row.eventId));
    const recoveredEventIds = new Set(recoveredRows.map((row) => row.eventId));
    if (!canDelegateCategory(sentEventIds.size, recoveredEventIds.size)) return;
  }
  const current = await requireCurrentUser();
  if (enable) {
    if (!resolvedSender?.ok) redirect("/dashboard/rules?error=autosend_identity");
    // Build the immutable scope snapshot from the category's enabled rules.
    const categoryRules = await db
      .select()
      .from(dunningRules)
      .where(and(eq(dunningRules.orgId, org.id), eq(dunningRules.category, category as "soft" | "expired" | "hard" | "invoice_unpaid"), eq(dunningRules.enabled, true)));
    if (categoryRules.length === 0) redirect("/dashboard/rules?error=autosend_no_rules");
    const snapshot = buildAutoSendSnapshot(
      { ...org, resolvedSender: resolvedSender.identity },
      category,
      categoryRules,
    );
    await db.transaction(async (tx) => {
      await tx.update(automationAuthorizations)
        .set({ status: "superseded", revokedAt: new Date() })
        .where(and(
          eq(automationAuthorizations.orgId, org.id),
          eq(automationAuthorizations.category, category as "soft" | "expired" | "hard" | "invoice_unpaid"),
          eq(automationAuthorizations.status, "active"),
        ));
      await tx.insert(automationAuthorizations).values({
        orgId: org.id,
        category: category as "soft" | "expired" | "hard" | "invoice_unpaid",
        snapshot: snapshot as unknown as Record<string, unknown>,
        templateSnapshot: snapshot.templateHashes,
        snapshotSha256: snapshotSha256(snapshot),
        status: "active",
        stepUpAt: new Date(),
        createdBy: current.user.id,
      });
    });
  } else {
    await db.update(automationAuthorizations)
      .set({ status: "revoked", revokedAt: new Date(), revokedBy: current.user.id })
      .where(and(
        eq(automationAuthorizations.orgId, org.id),
        eq(automationAuthorizations.category, category as "soft" | "expired" | "hard" | "invoice_unpaid"),
        eq(automationAuthorizations.status, "active"),
      ));
  }
  await db.update(dunningRules).set({
    requireApproval: !enable,
    version: sql`${dunningRules.version} + 1`,
  }).where(and(eq(dunningRules.orgId, org.id), eq(dunningRules.category, category as "soft" | "expired" | "hard" | "invoice_unpaid")));
  revalidatePath("/dashboard/rules");
}

/** Global pause: events not yet in `sending` stop immediately (engine re-checks org.sendingStatus). */
export async function saveDunningInstructionAction(formData: FormData) {
  const org = await requireOrgCapability("manageRules");
  const value = formData.get("instruction");
  if (typeof value !== "string" || (value && !Object.hasOwn(DUNNING_INSTRUCTIONS, value))) return;
  await db.update(orgs).set({ dunningInstruction: value ? value as DunningInstruction : null }).where(eq(orgs.id, org.id));
  revalidatePath("/dashboard/settings/automation");
  revalidatePath("/dashboard/approvals");
}

export async function pauseSendingAction() {
  const org = await requireOrgCapability("autoApprove");
  await requireRecentStepUp();
  await db.update(orgs).set({
    sendingStatus: "user_paused",
    sendingSuspendedAt: new Date(),
    sendingSuspendedReason: "operator_paused",
  }).where(eq(orgs.id, org.id));
  revalidatePath("/dashboard/settings");
  revalidatePath("/dashboard");
}

export async function resumeSendingAction() {
  const org = await requireOrgCapability("autoApprove");
  await requireRecentStepUp();
  const [currentOrg] = await db.select({ sendingStatus: orgs.sendingStatus })
    .from(orgs)
    .where(eq(orgs.id, org.id))
    .limit(1);
  if (!currentOrg || currentOrg.sendingStatus !== "user_paused") {
    redirect("/dashboard/settings/automation?error=sending_suspension_locked");
  }
  await db.update(orgs).set({
    sendingStatus: "active",
    sendingSuspendedAt: null,
    sendingSuspendedReason: null,
  }).where(eq(orgs.id, org.id));
  revalidatePath("/dashboard/settings");
  revalidatePath("/dashboard/settings/email");
  revalidatePath("/dashboard");
}

/** Revoke one category authorization and return that category to manual approval. */
export async function revokeAutomationAuthAction(formData: FormData) {
  const org = await requireOrgCapability("autoApprove");
  await requireRecentStepUp();
  const authId = String(formData.get("authorizationId") ?? "");
  const current = await requireCurrentUser();
  const [row] = await db
    .select({ id: automationAuthorizations.id, category: automationAuthorizations.category })
    .from(automationAuthorizations)
    .where(and(
      eq(automationAuthorizations.id, authId),
      eq(automationAuthorizations.orgId, org.id),
      eq(automationAuthorizations.status, "active"),
    ))
    .limit(1);
  if (!row) return;
  await db.transaction(async (tx) => {
    await tx.update(automationAuthorizations).set({
      status: "revoked",
      revokedAt: new Date(),
      revokedBy: current.user.id,
    }).where(eq(automationAuthorizations.id, row.id));
    await tx.update(dunningRules).set({
      requireApproval: true,
      version: sql`${dunningRules.version} + 1`,
    }).where(and(eq(dunningRules.orgId, org.id), eq(dunningRules.category, row.category)));
  });
  revalidatePath("/dashboard/settings");
  revalidatePath("/dashboard/rules");
}

export async function saveOrgAction(formData: FormData) {
  const org = await requireOrgCapability("manageRules");
  const current = await requireCurrentUser();
  const brandName = String(formData.get("brandName") ?? org.brandName)
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .trim()
    .slice(0, 80) || org.brandName;
  const replyToEmail = normalizeEmail(String(formData.get("replyToEmail") ?? org.replyToEmail));
  const keepingVerifiedReplyTo = replyToEmail === normalizeEmail(org.replyToEmail) && !!org.replyToVerifiedAt;
  if (replyToEmail !== current.user.emailNormalized && !keepingVerifiedReplyTo) {
    redirect("/dashboard/settings?error=reply_to_unverified");
  }
  await db.update(orgs).set({
    brandName,
    replyToEmail,
    replyToVerifiedAt: keepingVerifiedReplyTo ? org.replyToVerifiedAt : current.user.emailVerifiedAt,
  }).where(eq(orgs.id, org.id));
  revalidatePath("/dashboard/settings");
}

function emailSettingsRedirect(params: string): never {
  redirect(`/dashboard/settings/email?${params}`);
}

export async function addSendingDomainAction(formData: FormData) {
  const current = await requireRecentStepUp();
  await requireVerifiedUser();
  const org = await requireOrgCapability("manageRules");
  const result = await createSendingDomain({
    orgId: org.id,
    userId: current.user.id,
    rawDomain: String(formData.get("domain") ?? ""),
  });
  if (!result.ok) emailSettingsRedirect(`error=${result.reason}`);
  revalidatePath("/dashboard/settings/email");
  emailSettingsRedirect("domain_added=1");
}

export async function verifySendingDomainAction(formData: FormData) {
  await requireRecentStepUp();
  const org = await requireOrgCapability("manageRules");
  const domainId = String(formData.get("domainId") ?? "");
  const ownership = await verifyDomainOwnership({
    orgId: org.id,
    domainId,
  });
  if (!ownership.ok) emailSettingsRedirect(`error=${ownership.reason}`);
  const result = await refreshSendingDomain({
    orgId: org.id,
    domainId,
    verify: true,
  });
  if (!result.ok) emailSettingsRedirect(`error=${result.reason}`);
  revalidatePath("/dashboard/settings/email");
  emailSettingsRedirect("domain_checked=1");
}

export async function refreshSendingDomainAction(formData: FormData) {
  const org = await requireOrgCapability("manageRules");
  const result = await refreshSendingDomain({
    orgId: org.id,
    domainId: String(formData.get("domainId") ?? ""),
  });
  if (!result.ok) emailSettingsRedirect(`error=${result.reason}`);
  revalidatePath("/dashboard/settings/email");
  emailSettingsRedirect("domain_checked=1");
}

export async function setDefaultSendingDomainAction(formData: FormData) {
  await requireRecentStepUp();
  const org = await requireOrgCapability("manageRules");
  const result = await setDefaultSendingDomain({
    orgId: org.id,
    domainId: String(formData.get("domainId") ?? ""),
    fromName: String(formData.get("fromName") ?? ""),
    localPart: String(formData.get("localPart") ?? ""),
  });
  if (!result.ok) emailSettingsRedirect(`error=${result.reason}`);
  revalidatePath("/dashboard/settings/email");
  emailSettingsRedirect("sender_saved=1");
}

export async function setSenderModeAction(formData: FormData) {
  await requireRecentStepUp();
  const org = await requireOrgCapability("manageRules");
  const mode = formData.get("mode") === "custom_domain" ? "custom_domain" : "platform";
  const result = await setOrganizationSenderMode({ orgId: org.id, mode });
  if (!result.ok) emailSettingsRedirect(`error=${result.reason}`);
  revalidatePath("/dashboard/settings/email");
  emailSettingsRedirect("sender_saved=1");
}

export async function deleteSendingDomainAction(formData: FormData) {
  await requireRecentStepUp();
  const org = await requireOrgCapability("manageRules");
  const result = await removeSendingDomain({
    orgId: org.id,
    domainId: String(formData.get("domainId") ?? ""),
  });
  if (!result.ok) emailSettingsRedirect(`error=${result.reason}`);
  revalidatePath("/dashboard/settings/email");
  emailSettingsRedirect("domain_removed=1");
}

export async function startReplyVerificationAction(formData: FormData) {
  const current = await requireRecentStepUp();
  await requireVerifiedUser();
  const org = await requireOrgCapability("manageRules");
  const identity = await getRequestIdentity();
  const result = await startReplyVerification({
    orgId: org.id,
    userId: current.user.id,
    rawEmail: String(formData.get("email") ?? ""),
    ipHash: identity.ipHash,
  });
  if (!result.ok) {
    const retry = result.retryAfterSeconds ? `&retry=${result.retryAfterSeconds}` : "";
    emailSettingsRedirect(`error=${result.reason}${retry}`);
  }
  revalidatePath("/dashboard/settings/email");
  emailSettingsRedirect(`reply_pending=${encodeURIComponent(String(formData.get("email") ?? "").trim().toLowerCase())}`);
}

export async function verifyReplyAddressAction(formData: FormData) {
  const current = await requireRecentStepUp();
  const org = await requireOrgCapability("manageRules");
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const result = await verifyReplyAddress({
    orgId: org.id,
    userId: current.user.id,
    rawEmail: email,
    code: String(formData.get("code") ?? ""),
  });
  if (!result.ok) {
    emailSettingsRedirect(
      `error=${result.reason}${email ? `&reply_pending=${encodeURIComponent(email)}` : ""}`,
    );
  }
  revalidatePath("/dashboard/settings/email");
  emailSettingsRedirect("reply_verified=1");
}

export async function setDefaultReplyAddressAction(formData: FormData) {
  await requireRecentStepUp();
  const org = await requireOrgCapability("manageRules");
  const result = await setDefaultReplyAddress({
    orgId: org.id,
    addressId: String(formData.get("addressId") ?? ""),
  });
  if (!result.ok) emailSettingsRedirect(`error=${result.reason}`);
  revalidatePath("/dashboard/settings/email");
  emailSettingsRedirect("reply_saved=1");
}

export async function deleteReplyAddressAction(formData: FormData) {
  await requireRecentStepUp();
  const org = await requireOrgCapability("manageRules");
  const result = await removeReplyAddress({
    orgId: org.id,
    addressId: String(formData.get("addressId") ?? ""),
  });
  if (!result.ok) emailSettingsRedirect(`error=${result.reason}`);
  revalidatePath("/dashboard/settings/email");
  emailSettingsRedirect("reply_removed=1");
}

export async function saveConnectionSenderOverrideAction(formData: FormData) {
  await requireRecentStepUp();
  const org = await requireOrgCapability("manageRules");
  const modeRaw = String(formData.get("mode") ?? "inherit");
  const mode: SenderMode = modeRaw === "platform" || modeRaw === "custom_domain" || modeRaw === "mailbox"
    ? modeRaw
    : "inherit";
  const result = await saveConnectionSenderOverride({
    orgId: org.id,
    connectionId: String(formData.get("connectionId") ?? ""),
    mode,
    senderDomainId: String(formData.get("senderDomainId") ?? "") || null,
    fromName: String(formData.get("fromName") ?? "") || null,
    fromLocalPart: String(formData.get("fromLocalPart") ?? "") || null,
    replyToAddressId: String(formData.get("replyToAddressId") ?? "") || null,
    mailboxConnectionId: String(formData.get("mailboxConnectionId") ?? "") || null,
  });
  if (!result.ok) emailSettingsRedirect(`error=${result.reason}`);
  revalidatePath("/dashboard/settings/email");
  emailSettingsRedirect("connection_sender_saved=1");
}

export async function sendTestEmailAction(formData: FormData) {
  const current = await requireRecentStepUp();
  await requireVerifiedUser();
  const org = await requireOrgCapability("manageRules");
  const connectionId = String(formData.get("connectionId") ?? "") || null;
  const limit = await consumeRateLimit(
    "email-test-send",
    `${org.id}:${current.user.id}:${connectionId ?? "default"}`,
    RATE_LIMITS.testSend,
  );
  if (!limit.allowed) emailSettingsRedirect("error=test_email_rate_limited");
  const sender = await resolveSenderIdentity(org.id, connectionId);
  if (!sender.ok) emailSettingsRedirect(`error=${sender.reason}`);
  const to = current.user.emailNormalized;
  if (!to) emailSettingsRedirect("error=reply_invalid");
  let testVia: string;
  let testState: string;
  try {
    const result = await sendEmail({
      orgId: org.id,
      to,
      subject: connectionId
        ? "Oweline Stripe connection sender identity test"
        : "Oweline sending identity test",
      html: `<p>This is a test message from ${sender.identity.fromEmail}.</p><p>Reply-To: ${sender.identity.replyToEmail}</p>`,
      expectedIdentityHash: sender.identity.versionHash,
      connectionId,
      purpose: "test",
      idempotencyKey: `test:${org.id}:${current.user.id}:${connectionId ?? "default"}:${Math.floor(Date.now() / 60_000)}`,
    });
    testVia = result.via;
    testState = result.state;
  } catch {
    emailSettingsRedirect("error=test_email_failed");
  }
  if (testState !== "accepted") emailSettingsRedirect("error=test_email_unknown");
  revalidatePath("/dashboard/settings/email");
  revalidatePath("/dashboard/outbox");
  emailSettingsRedirect(`test_sent=${testVia === "outbox" ? "mock" : "provider"}`);
}

/** Safe exit is intentionally available in read-only/expired states. */
export async function pauseSendingIdentityAction() {
  await requireRecentStepUp();
  const { org } = await requireOrg();
  await db.update(orgs).set({
    sendingStatus: "user_paused",
    sendingSuspendedAt: new Date(),
    sendingSuspendedReason: "user_paused_sender",
  }).where(eq(orgs.id, org.id));
  await db.update(automationAuthorizations).set({
    status: "suspended",
    suspendReason: "sender_paused",
    revokedAt: new Date(),
  }).where(and(
    eq(automationAuthorizations.orgId, org.id),
    eq(automationAuthorizations.status, "active"),
  ));
  revalidatePath("/dashboard/settings/email");
  emailSettingsRedirect("sender_paused=1");
}

export async function testMailboxConnectionAction(formData: FormData) {
  const current = await requireRecentStepUp();
  await requireVerifiedUser();
  const org = await requireOrgCapability("manageRules");
  const mailboxId = String(formData.get("connectionId") ?? "");
  const limit = await consumeRateLimit(
    "email-test-send",
    `${org.id}:${current.user.id}:${mailboxId}`,
    RATE_LIMITS.testSend,
  );
  if (!limit.allowed) emailSettingsRedirect("error=test_email_rate_limited");
  const sender = await resolveSenderIdentity(org.id, null, {
    mailboxId,
    allowUnvalidatedMailbox: true,
  });
  if (!sender.ok) emailSettingsRedirect(`error=${sender.reason}`);
  let testVia: string;
  let testState: string;
  try {
    const result = await sendEmail({
      orgId: org.id,
      to: current.user.emailNormalized,
      subject: "Oweline mailbox sending identity test",
      html: `<p>This test message was sent from ${sender.identity.fromEmail}.</p><p>Reply-To: ${sender.identity.replyToEmail}</p>`,
      expectedIdentityHash: sender.identity.versionHash,
      mailboxId,
      allowUnvalidatedMailbox: true,
      purpose: "test",
      idempotencyKey: `test:${org.id}:${current.user.id}:${mailboxId}:${Math.floor(Date.now() / 60_000)}`,
    });
    testVia = result.via;
    testState = result.state;
  } catch {
    emailSettingsRedirect("error=test_email_failed");
  }
  if (testState !== "accepted") emailSettingsRedirect("error=test_email_unknown");
  revalidatePath("/dashboard/settings/email");
  revalidatePath("/dashboard/outbox");
  emailSettingsRedirect(`mailbox_tested=${testVia === "outbox" ? "mock" : "provider"}`);
}

export async function setDefaultMailboxAction(formData: FormData) {
  await requireRecentStepUp();
  const org = await requireOrgCapability("manageRules");
  const result = await setDefaultMailboxConnection({
    orgId: org.id,
    connectionId: String(formData.get("connectionId") ?? ""),
  });
  if (!result.ok) emailSettingsRedirect(`error=${result.reason}`);
  revalidatePath("/dashboard/settings/email");
  emailSettingsRedirect("gmail_default=1");
}

export async function setMailboxFromNameAction(formData: FormData) {
  await requireRecentStepUp();
  const org = await requireOrgCapability("manageRules");
  const connectionId = String(formData.get("connectionId") ?? "");
  const fromName = sanitizeSenderDisplayName(String(formData.get("fromName") ?? ""));
  if (!connectionId || !fromName) emailSettingsRedirect("error=from_invalid");
  const updated = await db.update(mailboxConnections).set({
    fromName,
    identityRevision: sql`${mailboxConnections.identityRevision} + 1`,
    updatedAt: new Date(),
  }).where(and(
    eq(mailboxConnections.id, connectionId),
    eq(mailboxConnections.orgId, org.id),
  )).returning({ id: mailboxConnections.id });
  if (updated.length === 0) emailSettingsRedirect("error=mailbox_not_found");
  await db.update(automationAuthorizations).set({
    status: "suspended",
    suspendReason: "sender_identity_changed",
    revokedAt: new Date(),
  }).where(and(
    eq(automationAuthorizations.orgId, org.id),
    eq(automationAuthorizations.status, "active"),
  ));
  revalidatePath("/dashboard/settings/email");
  emailSettingsRedirect("mailbox_saved=1");
}

/** Credential revocation is available even when the workspace is read-only. */
export async function disconnectMailboxAction(formData: FormData) {
  await requireRecentStepUp();
  const { org } = await requireOrg();
  const connectionId = String(formData.get("connectionId") ?? "");
  const [mailbox] = await db.select({
    transportKind: mailboxConnections.transportKind,
  }).from(mailboxConnections)
    .where(and(eq(mailboxConnections.id, connectionId), eq(mailboxConnections.orgId, org.id)))
    .limit(1);
  if (!mailbox) emailSettingsRedirect("error=mailbox_not_found");
  const result = mailbox.transportKind === "graph"
    ? await disconnectGraphConnection({ orgId: org.id, connectionId })
    : mailbox.transportKind === "smtp"
      ? await disconnectSmtpConnection({ orgId: org.id, connectionId })
      : await disconnectGmailConnection({ orgId: org.id, connectionId });
  if (!result.ok) emailSettingsRedirect("error=mailbox_not_found");
  if (org.defaultMailboxConnectionId === connectionId) {
    await db.update(orgs).set({
      senderIdentityMode: "platform",
      defaultMailboxConnectionId: null,
    }).where(eq(orgs.id, org.id));
  }
  await db.update(automationAuthorizations).set({
    status: "suspended",
    suspendReason: "mailbox_disconnected",
    revokedAt: new Date(),
  }).where(and(
    eq(automationAuthorizations.orgId, org.id),
    eq(automationAuthorizations.status, "active"),
  ));
  revalidatePath("/dashboard/settings/email");
  emailSettingsRedirect("mailbox_disconnected=1");
}

export async function connectSmtpMailboxAction(formData: FormData) {
  const current = await requireRecentStepUp();
  await requireVerifiedUser();
  const org = await requireOrgCapability("manageRules");
  const result = await createSmtpConnection({
    orgId: org.id,
    userId: current.user.id,
    presetId: String(formData.get("preset") ?? ""),
    email: String(formData.get("email") ?? ""),
    secret: String(formData.get("secret") ?? ""),
    fromName: String(formData.get("fromName") ?? ""),
  });
  if (!result.ok) emailSettingsRedirect(`error=${result.reason}`);
  revalidatePath("/dashboard/settings/email");
  emailSettingsRedirect("smtp_connected=1");
}

const MAX_WEBHOOK_ENDPOINTS = 5;

/** Growth+ only: registers an outbound webhook. The secret is shown once via a 60s cookie. */
export async function createWebhookEndpointAction(formData: FormData) {
  const org = await requireOrgCapability("securityManage");
  const tier = await getUserTier(org.ownerUserId);
  if (!tier.outboundWebhooks) {
    redirect("/dashboard/billing?error=entitlement&action=outboundWebhooks&reason=feature");
  }
  const rawUrl = String(formData.get("url") ?? "").trim();
  const events = formData
    .getAll("events")
    .map(String)
    .filter((value): value is WebhookEventType => (WEBHOOK_EVENTS as readonly string[]).includes(value));
  if (events.length === 0) redirect("/dashboard/settings?error=webhook_events");

  const guard = await validateWebhookUrl(rawUrl);
  if (!guard.ok) redirect(`/dashboard/settings?error=webhook_url&detail=${guard.reason}`);

  const existing = await db
    .select({ id: webhookEndpoints.id })
    .from(webhookEndpoints)
    .where(eq(webhookEndpoints.orgId, org.id));
  if (existing.length >= MAX_WEBHOOK_ENDPOINTS) redirect("/dashboard/settings?error=webhook_limit");

  const secret = generateWebhookSecret();
  await db.insert(webhookEndpoints).values({
    orgId: org.id,
    url: guard.url,
    secretEncrypted: encryptWebhookSecret(secret, org.id),
    events,
  });
  const store = await cookies();
  store.set("cr_webhook_secret", secret, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/dashboard/settings",
    maxAge: 60,
  });
  revalidatePath("/dashboard/settings");
  redirect("/dashboard/settings?webhook=created");
}

export async function deleteWebhookEndpointAction(formData: FormData) {
  const org = await requireOrgCapability("securityManage");
  const endpointId = String(formData.get("endpointId") ?? "");
  if (!endpointId) return;
  await db
    .delete(webhookEndpoints)
    .where(and(eq(webhookEndpoints.id, endpointId), eq(webhookEndpoints.orgId, org.id)));
  revalidatePath("/dashboard/settings");
}

/** Queues a synthetic delivery so the customer can verify their endpoint. */
export async function testWebhookEndpointAction(formData: FormData) {
  const org = await requireOrgCapability("securityManage");
  const tier = await getUserTier(org.ownerUserId);
  if (!tier.outboundWebhooks) {
    redirect("/dashboard/billing?error=entitlement&action=outboundWebhooks&reason=feature");
  }
  const endpointId = String(formData.get("endpointId") ?? "");
  if (!endpointId) return;
  const [endpoint] = await db
    .select({ id: webhookEndpoints.id })
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.id, endpointId), eq(webhookEndpoints.orgId, org.id)))
    .limit(1);
  if (!endpoint) return;
  await db.insert(webhookDeliveries).values({
    endpointId: endpoint.id,
    orgId: org.id,
    eventType: "webhook.test",
    payload: {
      id: globalThis.crypto.randomUUID(),
      type: "webhook.test",
      createdAt: new Date().toISOString(),
      data: { test: true },
    },
  });
  revalidatePath("/dashboard/settings");
}

export async function setRecoveryDigestAction(formData: FormData) {
  const org = await requireOrgCapability("notify");
  const enabled = formData.get("enabled") === "on";
  await db.update(orgs).set({ recoveryDigestEnabled: enabled }).where(eq(orgs.id, org.id));
  revalidatePath("/dashboard/settings");
}

/** Manual "send now": resets the 7-day window for the scheduled digest. */
export async function sendWeeklyDigestAction() {
  const org = await requireOrgCapability("notify");
  const [row] = await db
    .select({
      id: orgs.id,
      ownerUserId: orgs.ownerUserId,
      recoveryDigestEnabled: orgs.recoveryDigestEnabled,
      recoveryDigestLastSentAt: orgs.recoveryDigestLastSentAt,
    })
    .from(orgs)
    .where(eq(orgs.id, org.id))
    .limit(1);
  if (!row) return;
  const outcome = await runWeeklyDigestForOrg(
    { ...row, recoveryDigestEnabled: true },
    new Date(),
    { force: true },
  );
  revalidatePath("/dashboard/settings");
  redirect(`/dashboard/settings?digest=${outcome}`);
}

/**
 * Growth+ sharing: generates a fresh shareable health/recovery report for this
 * workspace. Starter keeps the in-app dashboard but cannot produce a link.
 */
export async function shareRecoveryReportAction() {
  await requireVerifiedUser();
  const { org } = await requireOrg();
  const tier = await getUserTier(org.ownerUserId);
  if (!tier.reportExport) {
    redirect("/dashboard/billing?error=entitlement&action=reportExport&reason=feature");
  }
  const token = await runHealthCheck(org.id);
  redirect(`/audit/report/${token}`);
}

export async function runAuditAction() {
  await getReadyDb();
  const identity = await getRequestIdentity();
  const ipLimit = await consumeRateLimit("audit:ip", identity.ip, RATE_LIMITS.auditIp, { failClosed: true });
  const globalLimit = await consumeRateLimit("audit:global", "all", RATE_LIMITS.auditGlobal, { failClosed: true });
  if (!ipLimit.allowed || !globalLimit.allowed) redirect("/audit?error=rate_limited");
  // Public health check: signed-in users audit their own org; anonymous
  // visitors audit the built-in demo dataset (no login wall on a public page).
  const so = await getSessionOrg();
  if (so) {
    const tier = await getUserTier(so.org.ownerUserId);
    if (!tier.reportExport) redirect("/dashboard/billing?error=entitlement&action=reportExport&reason=feature");
  }
  if (!so) redirect("/audit/report/demo");
  const token = await runHealthCheck(so.org.id);
  redirect(`/audit/report/${token}`);
}

const MOCK_CYCLE_DAYS: Record<Cycle, number> = { month: 30, quarter: 90, year: 365 };

export async function subscribeAction(formData: FormData) {
  const currentUser = await requireRecentStepUp();
  if (!checkoutAllowedForUser({ id: currentUser.user.id, role: currentUser.user.role })) {
    redirect(`/dashboard/billing?error=${CHECKOUT_DISABLED}`);
  }
  const tier = String(formData.get("tier") ?? formData.get("plan") ?? "");
  const cycle = String(formData.get("cycle") ?? "quarter");
  // Only catalog enums are accepted; anything else is dropped silently rather
  // than coerced into a default purchase.
  if (!isTier(tier) || !isCycle(cycle)) return;
  if (isProtectedAdminPlan(currentUser.user.role)) {
    await recordSecurityEvent({ type: "billing.admin_plan_protected", userId: currentUser.user.id });
    redirect("/dashboard/billing?error=admin_plan_protected");
  }

  if (!isLocalMockDeveloperMode()) {
    const orgId = await getOwnerOrgId(currentUser.user.id);
    if (!orgId) redirect("/dashboard/settings?error=oauth_failed");
    const result = await startSelfServeCheckout({ userId: currentUser.user.id, orgId, tier, cycle });
    if (result.kind === "missing_price") redirect("/dashboard/billing?error=missing_price_env");
    if (result.kind === "redirect") redirect(result.url);
    if (result.kind === "portal") redirect("/dashboard/billing?error=existing_subscription");
    if (result.kind === "in_progress") redirect("/dashboard/billing?error=checkout_in_progress");
    if (result.kind === "product_mismatch") redirect("/dashboard/billing?error=product_mismatch");
    if (result.kind === "admin_plan_protected") redirect("/dashboard/billing?error=admin_plan_protected");
    if (result.kind === "checkout_disabled") redirect("/dashboard/billing?error=checkout_disabled");
    redirect("/dashboard/billing?error=checkout_failed");
  }

  // Local-review shortcut. Never reachable in production (see
  // isLocalMockDeveloperMode).
  await cancelOpenRequests(currentUser.user.id, "mock_plan_reset");
  await db.delete(plansBilling).where(eq(plansBilling.userId, currentUser.user.id));
  await db.insert(plansBilling).values({
    userId: currentUser.user.id,
    plan: tier,
    billingCycle: cycle,
    status: "active",
    trialEndsAt: null,
    currentPeriodEnd: new Date(Date.now() + MOCK_CYCLE_DAYS[cycle] * 86_400_000),
    lastSyncedAt: new Date(),
  });
  // Local review only: keep the demo workspace's rich ruleset intact.
  if (currentUser.user.id !== DEMO_USER_ID) {
    await enforceTierRuleLimits(currentUser.user.id, TIERS[tier]);
  }
  await enforceTierStripeConnections(currentUser.user.id, TIERS[tier].maxStripeConnections);
  revalidatePath("/dashboard/billing");
  redirect("/dashboard/billing?success=1");
}


/**
 * Local-review simulation of a plan change.
 *
 * Only reachable when the developer mode is on, which is never true in
 * production. It mirrors the real flow: an upgrade opens a new entitlement
 * window and keeps the period end, a downgrade is scheduled for the end of
 * the paid period and the customer picks the resources to keep.
 */
async function simulatePlanChangeLocally(input: {
  userId: string;
  orgId: string;
  row: typeof plansBilling.$inferSelect;
  from: { tier: Tier; cycle: Cycle };
  to: { tier: Tier; cycle: Cycle };
  decision: { direction: string };
  idempotencyKey: string;
  retention: RetentionInput[];
}): Promise<void> {
  const { userId, orgId, row, from, to, decision, idempotencyKey } = input;
  const tierId = to.tier;
  const tier = TIERS[tierId];

  if (decision.direction === "upgrade") {
    const request = await createChangeRequest({
      userId,
      kind: "upgrade",
      fromTier: from.tier,
      fromCycle: from.cycle,
      toTier: to.tier,
      toCycle: to.cycle,
      fromProductId: row.stripePriceId,
      toProductId: `local:${tierId}:${to.cycle}`,
      status: "confirmed",
      effectiveAt: null,
      estimatedTotalCents: CATALOG[to.tier][to.cycle],
      quoteKind: "estimate",
      snapshotVersion: row.rowVersion,
      subscriptionId: row.stripeSubscriptionId,
      idempotencyKey: idempotencyKey || null,
    });
    const periodEnd = row.currentPeriodEnd ?? new Date(Date.now() + 90 * 86_400_000);
    await db
      .update(plansBilling)
      .set({
        plan: tierId,
        billingCycle: to.cycle,
        entitlementTier: tierId,
        entitlementCycle: to.cycle,
        entitlementUntil: periodEnd,
        paidThrough: periodEnd,
        status: "active",
        rowVersion: row.rowVersion + 1,
      })
      .where(eq(plansBilling.id, row.id));
    await openEntitlementWindow({
      userId,
      tier: tierId,
      cycle: to.cycle,
      validFrom: new Date(),
      validUntil: periodEnd,
      source: "payment",
      reference: request.id,
    });
    await transitionChangeRequest(request.id, "applied", { appliedAt: new Date() });
    await enforceTierRuleLimits(userId, tier);
    await enforceTierStripeConnections(userId, tier.maxStripeConnections);
    await grantSendingBudget({
      orgId,
      kind: from.tier === tierId ? "tier_start" : "upgrade_prorated",
      tierId,
      fromTierId: from.tier,
      reference: request.id,
    });
    return;
  }

  // Downgrade or cycle change: effective at the end of the paid period.
  const effectiveAt = row.currentPeriodEnd ?? new Date(Date.now() + 90 * 86_400_000);
  const request = await createChangeRequest({
    userId,
    kind: decision.direction === "downgrade" ? "downgrade" : "cycle_change",
    fromTier: from.tier,
    fromCycle: from.cycle,
    toTier: to.tier,
    toCycle: to.cycle,
    fromProductId: row.stripePriceId,
    toProductId: `local:${tierId}:${to.cycle}`,
    status: "confirmed",
    effectiveAt,
    estimatedTotalCents: CATALOG[to.tier][to.cycle],
    quoteKind: "estimate",
    snapshotVersion: row.rowVersion,
    subscriptionId: row.stripeSubscriptionId,
    idempotencyKey: idempotencyKey || null,
  });
  if (input.retention.length > 0) await saveRetentionChoices(orgId, input.retention);
  await transitionChangeRequest(request.id, "scheduled");
  await db
    .update(plansBilling)
    .set({
      pendingTier: tierId,
      pendingCycle: to.cycle,
      pendingKind: decision.direction === "downgrade" ? "downgrade" : "cycle_change",
      pendingEffectiveAt: effectiveAt,
      pendingRequestId: request.id,
      rowVersion: row.rowVersion + 1,
    })
    .where(eq(plansBilling.id, row.id));
}

const cycleChangeLocks = new Map<string, Promise<void>>();

async function withCycleChangeLock<T>(key: string, task: () => Promise<T>): Promise<T> {
  while (cycleChangeLocks.has(key)) await cycleChangeLocks.get(key);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  cycleChangeLocks.set(key, gate);
  try {
    return await task();
  } finally {
    cycleChangeLocks.delete(key);
    release();
  }
}

function parseRetention(formData: FormData): RetentionInput[] {
  const out: RetentionInput[] = [];
  for (const raw of formData.getAll("retention")) {
    const value = String(raw);
    const separator = value.indexOf(":");
    if (separator <= 0) continue;
    const resourceType = value.slice(0, separator);
    const resourceId = value.slice(separator + 1);
    if (!resourceId) continue;
    if (!["stripe_connection", "sending_domain", "mailbox_connection", "reply_to"].includes(resourceType)) continue;
    out.push({ resourceType: resourceType as RetentionInput["resourceType"], resourceId });
  }
  return out;
}

/**
 * The single entry point for changing an existing subscription.
 *
 * Rules that must not be broken:
 * - The target tier and cycle are catalog enums, resolved on the server.
 *   The client never sends a product id, an amount or a customer id.
 * - Only one live request per account. A second submission is refused
 *   instead of queued.
 * - An upgrade only grants the higher tier once the provider reports a
 *   matching paid transaction. The API response alone is not a payment.
 * - A downgrade or a cycle change never changes entitlements today. It is
 *   recorded, the current term keeps its end date, and the customer pays
 *   again at the end of the term.
 * - The administrator plan is protected in every path.
 */
export async function requestPlanChangeAction(formData: FormData) {
  const currentUser = await requireRecentStepUp();
  await requireVerifiedUser();
  const tier = String(formData.get("tier") ?? "");
  const cycle = String(formData.get("cycle") ?? "");
  if (!isTier(tier) || !isCycle(cycle)) redirect("/dashboard/billing?error=invalid_selection");
  if (isProtectedAdminPlan(currentUser.user.role)) {
    await recordSecurityEvent({ type: "billing.admin_plan_protected", userId: currentUser.user.id });
    redirect("/dashboard/billing?error=admin_plan_protected");
  }

  const userId = currentUser.user.id;
  const orgId = await getOwnerOrgId(userId);
  if (!orgId) redirect("/dashboard/settings?error=oauth_failed");

  const [row] = await db.select().from(plansBilling).where(eq(plansBilling.userId, userId)).limit(1);
  const effective = await getUserTier(userId);

  // A first purchase is a checkout, not an upgrade, and it ends the trial as
  // soon as the payment lands. A trial, a free account and an account with no
  // plan are first purchases; anything else is a change of an existing plan.
  const firstPurchase =
    !row?.stripeSubscriptionId
    && (!row?.plan || ["free", "trial", "read_only"].includes(row.plan))
    && effective.id !== "trial";
  if (firstPurchase) {
    const result = await startSelfServeCheckout({ userId, orgId, tier, cycle });
    if (result.kind === "missing_price") redirect("/dashboard/billing?error=missing_price_env");
    if (result.kind === "redirect") redirect(result.url);
    if (result.kind === "portal") redirect("/dashboard/billing?error=existing_subscription");
    if (result.kind === "in_progress") redirect("/dashboard/billing?error=checkout_in_progress");
    if (result.kind === "product_mismatch") redirect("/dashboard/billing?error=product_mismatch");
    if (result.kind === "admin_plan_protected") redirect("/dashboard/billing?error=admin_plan_protected");
    redirect("/dashboard/billing?error=checkout_failed");
  }

  // The provider product is the source of truth for a live subscription. A
  // local-review account has no provider product, so the stored plan is used
  // instead; the matrix behaves the same either way.
  const currentEntry = catalogEntryFromProductId(row.stripePriceId);
  const fromTier = currentEntry?.tier ?? (isTier(row.plan) ? row.plan : null);
  const fromCycle = currentEntry?.cycle ?? (isCycle(row.billingCycle) ? row.billingCycle : null);
  if (!fromTier || !fromCycle) redirect("/dashboard/billing?error=unknown_subscription");
  const from = { tier: fromTier, cycle: fromCycle };
  const to = { tier, cycle };
  const decision = planChangeDecision(from, to);
  if (decision.direction === "none") redirect("/dashboard/billing?error=same_plan");

  const flag =
    decision.direction === "upgrade"
      ? "self_serve_upgrade"
      : decision.direction === "downgrade"
        ? "self_serve_downgrade"
        : "self_serve_cycle_change";
  if (!billingFlagAllows(flag, userId)) redirect("/dashboard/billing?error=feature_disabled");

  // Idempotency: a double click or a retried submit must not create two
  // requests and must not charge twice.
  const idempotencyKey = String(formData.get("idempotencyKey") ?? "").trim();
  if (idempotencyKey) {
    const existing = await findChangeRequestByIdempotencyKey(idempotencyKey);
    if (existing) redirect("/dashboard/billing?changed=1");
  }
  const open = await getOpenChangeRequest(userId);
  if (open) redirect("/dashboard/billing?error=change_in_progress");

  // Two browsers: the second one works from a stale view and must be asked
  // to confirm again instead of acting on an old price.
  const snapshotVersion = Number(formData.get("snapshotVersion") ?? "0");
  if (Number.isFinite(snapshotVersion) && snapshotVersion > 0 && row.rowVersion !== snapshotVersion) {
    redirect("/dashboard/billing?error=stale_snapshot");
  }

  return withCycleChangeLock(userId, async () => {
    if (isLocalMockDeveloperMode()) {
      await simulatePlanChangeLocally({
        userId,
        orgId,
        row,
        from,
        to,
        decision,
        idempotencyKey,
        retention: parseRetention(formData),
      });
      revalidatePath("/dashboard/billing");
      redirect("/dashboard/billing?changed=1");
    }

    const verified = await verifyCreemProduct(tier, cycle);
    if (!verified.ok) redirect("/dashboard/billing?error=product_mismatch");

    if (decision.direction === "upgrade") {
      const quote = buildUpgradeQuote({
        from,
        to,
        periodStart: row.currentPeriodStart,
        periodEnd: row.currentPeriodEnd,
        now: new Date(),
      });
      if (!quote) redirect("/dashboard/billing?error=no_period_end");

      const request = await createChangeRequest({
        userId,
        kind: "upgrade",
        fromTier: from.tier,
        fromCycle: from.cycle,
        toTier: to.tier,
        toCycle: to.cycle,
        fromProductId: row.stripePriceId,
        toProductId: verified.productId,
        status: "confirmed",
        effectiveAt: null,
        estimatedCreditCents: quote.creditCents,
        estimatedChargeCents: quote.chargeCents,
        estimatedTaxCents: null,
        estimatedTotalCents: quote.netCents,
        quoteKind: "estimate",
        snapshotVersion: row.rowVersion,
        subscriptionId: row.stripeSubscriptionId,
        idempotencyKey: idempotencyKey || null,
      });

      const result = await upgradeCreemSubscription({
        subscriptionId: row.stripeSubscriptionId as string,
        productId: verified.productId,
        updateBehavior: "proration-charge-immediately",
      });
      if (!result.ok) {
        await transitionChangeRequest(request.id, "failed", { lastError: result.detail });
        redirect(`/dashboard/billing?error=change_failed&detail=${encodeURIComponent(result.detail)}`);
      }
      // The higher tier waits for the paid transaction. Until then the
      // account keeps the tier it already paid for.
      await transitionChangeRequest(request.id, "awaiting_payment");
      const snapshot = await fetchCreemSubscription(row.stripeSubscriptionId as string);
      if (snapshot.ok) await syncCreemSubscriptionSnapshot(snapshot.data);

      await recordSecurityEvent({
        type: "billing.subscription_change_requested",
        userId,
        metadata: {
          from,
          to,
          direction: decision.direction,
          estimateCents: quote.netCents,
          requestId: request.id,
        },
      });
      revalidatePath("/dashboard/billing");
      redirect("/dashboard/billing?changed=1");
    }

    // Downgrade and cycle change: effective at the end of the paid term.
    const effectiveAt = row.currentPeriodEnd;
    if (!effectiveAt) redirect("/dashboard/billing?error=no_period_end");
    const kind = decision.direction === "downgrade" ? "downgrade" : "cycle_change";
    const request = await createChangeRequest({
      userId,
      kind,
      fromTier: from.tier,
      fromCycle: from.cycle,
      toTier: to.tier,
      toCycle: to.cycle,
      fromProductId: row.stripePriceId,
      toProductId: verified.productId,
      status: "confirmed",
      effectiveAt,
      estimatedCreditCents: 0,
      estimatedChargeCents: 0,
      estimatedTaxCents: null,
      estimatedTotalCents: CATALOG[tier][cycle],
      quoteKind: "estimate",
      snapshotVersion: row.rowVersion,
      subscriptionId: row.stripeSubscriptionId,
      idempotencyKey: idempotencyKey || null,
    });

    const retention = parseRetention(formData);
    if (retention.length > 0) await saveRetentionChoices(orgId, retention);

    // Stop the current product from renewing at the old price. Without this
    // the customer would be charged the old tier again at the end of the
    // term and the scheduled change would never take effect.
    const cancelled = await cancelCreemSubscription({
      subscriptionId: row.stripeSubscriptionId as string,
      mode: "scheduled",
    });
    if (!cancelled.ok) {
      await transitionChangeRequest(request.id, "failed", { lastError: cancelled.detail });
      redirect(`/dashboard/billing?error=change_failed&detail=${encodeURIComponent(cancelled.detail)}`);
    }

    await transitionChangeRequest(request.id, "scheduled");
    await db
      .update(plansBilling)
      .set({
        pendingTier: tier,
        pendingCycle: cycle,
        pendingKind: kind,
        pendingEffectiveAt: effectiveAt,
        pendingRequestId: request.id,
        rowVersion: row.rowVersion + 1,
      })
      .where(eq(plansBilling.id, row.id));

    await recordSecurityEvent({
      type: "billing.subscription_change_scheduled",
      userId,
      metadata: { from, to, kind, effectiveAt: effectiveAt.toISOString(), requestId: request.id },
    });
    revalidatePath("/dashboard/billing");
    redirect("/dashboard/billing?changed=1");
  });
}

/** Cancels a scheduled change and restores the current product. */
export async function cancelScheduledChangeAction(formData: FormData) {
  const currentUser = await requireRecentStepUp();
  await requireVerifiedUser();
  if (isProtectedAdminPlan(currentUser.user.role)) {
    await recordSecurityEvent({ type: "billing.admin_plan_protected", userId: currentUser.user.id });
    redirect("/dashboard/billing?error=admin_plan_protected");
  }
  const userId = currentUser.user.id;
  const requestId = String(formData.get("requestId") ?? "");
  const request = await getChangeRequest(requestId);
  if (!request || request.userId !== userId) redirect("/dashboard/billing?error=not_found");
  if (!["scheduled", "provider_prepared"].includes(request.status)) {
    redirect("/dashboard/billing?error=not_cancelable");
  }
  const [row] = await db.select().from(plansBilling).where(eq(plansBilling.userId, userId)).limit(1);
  if (!row) redirect("/dashboard/billing?error=no_subscription");

  // Restore the product that renews at the end of the term. The paid period
  // is untouched, so nothing is charged.
  if (
    row.stripeSubscriptionId
    && request.fromTier
    && request.fromCycle
    && isTier(request.fromTier)
    && isCycle(request.fromCycle)
  ) {
    const verified = await verifyCreemProduct(request.fromTier, request.fromCycle);
    if (verified.ok) {
      const restored = await upgradeCreemSubscription({
        subscriptionId: row.stripeSubscriptionId,
        productId: verified.productId,
        updateBehavior: "proration-none",
      });
      if (!restored.ok) {
        await transitionChangeRequest(requestId, "needs_support", { lastError: restored.detail });
        redirect(`/dashboard/billing?error=change_failed&detail=${encodeURIComponent(restored.detail)}`);
      }
    }
  }

  await transitionChangeRequest(requestId, "canceled", { lastError: "canceled_by_user" });
  await db
    .update(plansBilling)
    .set({
      pendingTier: null,
      pendingCycle: null,
      pendingKind: null,
      pendingEffectiveAt: null,
      pendingRequestId: null,
      rowVersion: row.rowVersion + 1,
    })
    .where(eq(plansBilling.id, row.id));
  await recordSecurityEvent({
    type: "billing.subscription_change_canceled",
    userId,
    metadata: { requestId, from: { tier: request.fromTier, cycle: request.fromCycle } },
  });
  revalidatePath("/dashboard/billing");
  redirect("/dashboard/billing?changed=1");
}

/**
 * Stops the active Creem subscription from renewing at the end of the paid
 * period. Access and entitlements stay untouched until that date.
 *
 * This deliberately ignores the BILLING_SELF_SERVE_* flags. Cancelling is a
 * legal obligation, not an optional upgrade path, so it must stay reachable
 * while every self-serve change flag is off.
 */
export async function cancelSubscriptionAction() {
  const currentUser = await requireRecentStepUp();
  if (isProtectedAdminPlan(currentUser.user.role)) {
    await recordSecurityEvent({ type: "billing.admin_plan_protected", userId: currentUser.user.id });
    redirect("/dashboard/billing?error=admin_plan_protected");
  }
  const userId = currentUser.user.id;
  const [row] = await db.select().from(plansBilling).where(eq(plansBilling.userId, userId)).limit(1);
  if (!row?.stripeSubscriptionId) redirect("/dashboard/billing?error=no_subscription");
  if (row.cancelAtPeriodEnd) redirect("/dashboard/billing?subscription_canceled=1");
  if (!subscriptionCancellable(row)) redirect("/dashboard/billing?error=not_cancelable");

  const cancelled = await cancelCreemSubscription({
    subscriptionId: row.stripeSubscriptionId,
    mode: "scheduled",
  });
  if (!cancelled.ok) {
    await recordSecurityEvent({
      type: "billing.subscription_change_failed",
      userId,
      metadata: { action: "cancel_subscription", detail: cancelled.detail },
    });
    redirect(`/dashboard/billing?error=change_failed&detail=${encodeURIComponent(cancelled.detail)}`);
  }

  await db
    .update(plansBilling)
    .set({
      cancelAtPeriodEnd: true,
      nextChargeAt: null,
      lastSyncedAt: new Date(),
      rowVersion: row.rowVersion + 1,
    })
    .where(eq(plansBilling.id, row.id));
  await recordSecurityEvent({
    type: "billing.subscription_cancel_scheduled",
    userId,
    metadata: {
      subscriptionId: row.stripeSubscriptionId,
      mode: "scheduled",
      currentPeriodEnd: row.currentPeriodEnd?.toISOString() ?? null,
    },
  });
  revalidatePath("/dashboard/billing");
  redirect("/dashboard/billing?subscription_canceled=1");
}

/**
 * Records a refund request. Creem is the merchant of record, so Creem
 * executes the refund: the customer finishes in the Creem portal and the
 * refund event that comes back closes the entitlement.
 */
export async function requestRefundAction() {
  const currentUser = await requireRecentStepUp();
  await requireVerifiedUser();
  if (isProtectedAdminPlan(currentUser.user.role)) {
    await recordSecurityEvent({ type: "billing.admin_plan_protected", userId: currentUser.user.id });
    redirect("/dashboard/billing?error=admin_plan_protected");
  }
  const userId = currentUser.user.id;
  const [row] = await db.select().from(plansBilling).where(eq(plansBilling.userId, userId)).limit(1);
  if (!row) redirect("/dashboard/billing?error=no_subscription");
  const eligible = await getRefundEligibility(userId, {
    plan: row.plan,
    billingCycle: row.billingCycle,
    status: row.status,
    firstTermRefundUsedAt: row.firstTermRefundUsedAt,
  });
  if (!eligible.eligible) redirect("/dashboard/billing?error=refund_not_eligible");
  const open = await getOpenChangeRequest(userId);
  if (open) redirect("/dashboard/billing?error=change_in_progress");

  await createChangeRequest({
    userId,
    kind: "refund",
    fromTier: row.plan,
    fromCycle: row.billingCycle,
    toTier: null,
    toCycle: null,
    fromProductId: row.stripePriceId,
    toProductId: null,
    status: "confirmed",
    effectiveAt: new Date(),
    estimatedCreditCents: null,
    estimatedChargeCents: null,
    estimatedTaxCents: null,
    estimatedTotalCents: null,
    quoteKind: "estimate",
    snapshotVersion: row.rowVersion,
    subscriptionId: row.stripeSubscriptionId,
  });
  await recordSecurityEvent({
    type: "billing.refund_requested",
    userId,
    metadata: { cycle: row.billingCycle, plan: row.plan },
  });
  revalidatePath("/dashboard/billing");
  redirect("/dashboard/billing?refund_requested=1");
}

/**
 * Starts the purchase for a scheduled change that has reached its end date.
 * The customer pays again at the end of the term to keep any access.
 */
export async function recheckoutScheduledPlanAction(formData: FormData) {
  const currentUser = await requireRecentStepUp();
  await requireVerifiedUser();
  if (isProtectedAdminPlan(currentUser.user.role)) {
    await recordSecurityEvent({ type: "billing.admin_plan_protected", userId: currentUser.user.id });
    redirect("/dashboard/billing?error=admin_plan_protected");
  }
  const userId = currentUser.user.id;
  const orgId = await getOwnerOrgId(userId);
  if (!orgId) redirect("/dashboard/settings?error=oauth_failed");
  const [row] = await db.select().from(plansBilling).where(eq(plansBilling.userId, userId)).limit(1);
  const tier = String(formData.get("tier") ?? row?.pendingTier ?? "");
  const cycle = String(formData.get("cycle") ?? row?.pendingCycle ?? "");
  if (!isTier(tier) || !isCycle(cycle)) redirect("/dashboard/billing?error=invalid_selection");
  const result = await startSelfServeCheckout({ userId, orgId, tier, cycle });
  if (result.kind === "missing_price") redirect("/dashboard/billing?error=missing_price_env");
  if (result.kind === "redirect") redirect(result.url);
  if (result.kind === "portal") redirect("/dashboard/billing?error=existing_subscription");
  if (result.kind === "in_progress") redirect("/dashboard/billing?error=checkout_in_progress");
  if (result.kind === "product_mismatch") redirect("/dashboard/billing?error=product_mismatch");
  redirect("/dashboard/billing?error=checkout_failed");
}

/** Dev helper: mark one overdue open invoice as paid to demo the recovery attribution flow. */
export async function simulateRecoveryAction() {
  if (!isLocalMockDeveloperMode()) redirect("/dashboard/settings/connections?error=mock_only");
  await requireOrgCapability("approve");
  const { conn } = await requireOrg();
  if (!conn || conn.status !== "active" || !conn.stripeAccountId) return;
  const rows = await db
    .select({ inv: invoices, cust: customers })
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .where(and(eq(invoices.connectionId, conn.id), eq(invoices.status, "open")))
    .limit(20);
  const overdue = rows.filter((r) => r.inv.dueDate.getTime() < Date.now());
  if (overdue.length > 0) {
    const target = overdue[0];
    await handleStripeEvent({
      id: `evt_sim_paid_${Date.now()}`,
      type: "invoice.paid",
      account: conn.stripeAccountId,
      data: { object: { id: target.inv.stripeInvoiceId, customer: target.cust.stripeCustomerId, amount_paid: target.inv.amountDue } },
    });
  }
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/invoices");
}

/** Import the last 90 days of Stripe history. Imported invoices stay PAUSED (backfill_status='imported') */
export async function runBackfillAction(formData: FormData) {
  await requireOrgCapability("import");
  const { org } = await requireOrg();
  const connectionId = String(formData.get("connectionId") ?? "");
  if (!connectionId) redirect("/dashboard/settings/connections?error=not_connected");
  const [conn] = await db
    .select()
    .from(stripeConnections)
    .where(and(
      eq(stripeConnections.id, connectionId),
      eq(stripeConnections.orgId, org.id),
      eq(stripeConnections.status, "active"),
    ))
    .limit(1);
  if (!conn || !conn.stripeAccountId) {
    redirect("/dashboard/settings/connections?error=not_connected");
  }
  const provider = await getProviderForConnection(conn);
  const list = await provider.fetchHistoricalInvoices(conn.id);
  let imported = 0;
  for (const h of list) {
    if (await importHistoricalInvoice(conn, h)) imported++;
  }
  redirect("/dashboard/backfill?imported=" + imported);
}

/** Batch-confirm imported invoices by aging bucket; only then does the engine chase them. */
export async function confirmBackfillAction(formData: FormData) {
  await requireOrgCapability("import");
  const { org } = await requireOrg();
  const connectionId = String(formData.get("connectionId") ?? "");
  if (!connectionId) redirect("/dashboard/backfill");
  const [conn] = await db
    .select({ id: stripeConnections.id })
    .from(stripeConnections)
    .where(and(
      eq(stripeConnections.id, connectionId),
      eq(stripeConnections.orgId, org.id),
      eq(stripeConnections.status, "active"),
    ))
    .limit(1);
  if (!conn) redirect("/dashboard/backfill");
  const buckets = formData.getAll("bucket").map(String); // "0_30" | "31_60" | "61p"
  if (buckets.length === 0) redirect("/dashboard/backfill");
  const { selectedApprovalIds } = await import("@/lib/dunning/business-safety");
  const invoiceIds = selectedApprovalIds(formData.getAll("invoiceId"));
  if (invoiceIds.length === 0) redirect("/dashboard/backfill");
  const rows = await db
    .select({ id: invoices.id, dueDate: invoices.dueDate })
    .from(invoices)
    .where(and(eq(invoices.connectionId, conn.id), eq(invoices.backfillStatus, "imported"), eq(invoices.status, "open"), inArray(invoices.id, invoiceIds)));
  const day = 86_400_000;
  const now = Date.now();
  const ids = rows
    .filter((r) => {
      const over = Math.floor((now - r.dueDate.getTime()) / day);
      if (buckets.includes("0_30") && over <= 30) return true;
      if (buckets.includes("31_60") && over > 30 && over <= 60) return true;
      if (buckets.includes("61p") && over > 60) return true;
      return false;
    })
    .map((r) => r.id);
  if (ids.length > 0) await db.update(invoices).set({ backfillStatus: "confirmed" }).where(and(eq(invoices.connectionId, conn.id), eq(invoices.backfillStatus, "imported"), inArray(invoices.id, ids)));
  revalidatePath("/dashboard/backfill");
  revalidatePath("/dashboard/invoices");
  redirect("/dashboard/backfill?confirmed=" + ids.length);
}

/** Log a phone-call outcome from the call list; a promised date auto-pauses emails. */
export async function callOutcomeAction(formData: FormData) {
  const org = await requireOrgCapability("approve");
  const invoiceId = String(formData.get("invoiceId") ?? "");
  const outcome = String(formData.get("outcome") ?? "");
  const promisedRaw = String(formData.get("promisedDate") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 1000);
  if (!invoiceId || !["connected", "promised", "no_answer"].includes(outcome)) return;
  if (!(await isInvoiceOwnedByOrg(invoiceId, org.id))) return;
  const promisedDate = outcome === "promised" && /^\d{4}-\d{2}-\d{2}$/.test(promisedRaw) ? new Date(promisedRaw) : null;
  if (outcome === "promised" && (!promisedDate || !Number.isFinite(promisedDate.getTime())
    || promisedDate.toISOString().slice(0, 10) !== promisedRaw)) return;
  if (promisedDate && caseWorkflowEnabled(org.id)) {
    const rawAmount = String(formData.get("promiseAmount") ?? "");
    if (!/^\d+$/.test(rawAmount) || !Number.isSafeInteger(Number(rawAmount)) || Number(rawAmount) < 1) return;
    await mutateCase({ orgId: org.id, actorId: org.ownerUserId, invoiceId,
      requestKey: `legacy-call:${invoiceId}:${promisedRaw}:${rawAmount}`,
      change: { type: "create_promise", dueDate: promisedRaw, amount: Number(rawAmount), source: "phone", note },
      onApplied: async (tx) => { await tx.insert(callOutcomes).values({ invoiceId, outcome, promisedDate, note: note || null }); } });
  } else {
    await db.transaction(async (tx) => {
      const [owned] = await tx.select({ id: invoices.id, status: invoices.status }).from(invoices)
        .innerJoin(stripeConnections, eq(invoices.connectionId, stripeConnections.id))
        .where(and(eq(invoices.id, invoiceId), eq(stripeConnections.orgId, org.id))).for("update");
      if (!owned || (promisedDate && owned.status !== "open")) return;
      await tx.insert(callOutcomes).values({ invoiceId, outcome, promisedDate, note: note || null });
      if (promisedDate) {
        const [active] = await tx.select({ id: receivableCases.id }).from(receivableCases)
          .where(and(eq(receivableCases.orgId, org.id), eq(receivableCases.invoiceId, invoiceId),
            eq(receivableCases.kind, "promise"), eq(receivableCases.status, "active"))).limit(1);
        if (!active) await tx.update(invoices).set({ promisedPaymentDate: promisedDate }).where(eq(invoices.id, invoiceId));
      }
    });
  }
  revalidatePath("/dashboard");
}
