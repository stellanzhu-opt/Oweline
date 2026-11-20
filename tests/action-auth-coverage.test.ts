import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Structural guard: every exported server action in `actions.ts` must either
 * sit behind a tenant capability check (`requireOrgCapability`) or a step-up
 * check, unless it is explicitly account-level or public.
 *
 * This exists because a single missing gate silently turns into a subscription
 * bypass: hiding a button in the UI is not authorization.
 */

const ACTIONS_PATH = path.join(process.cwd(), "src/app/actions.ts");

/** Public entry points and account-level operations that own no tenant data. */
const ALLOWED_WITHOUT_TENANT_GATE = new Set([
  // Public auth entry points
  "signInDemoAction",
  "signInCredentialsAction",
  "signInMfaAction",
  "signInMfaAction",
  "startGoogleSignInAction",
  "completeGoogleSignupAction",
  // Public OTP auth entry points (rate-limited + Turnstile inside).
  "requestSignupCodeAction",
  "verifySignupCodeAction",
  "completeSignupAction",
  "requestLoginCodeAction",
  "verifyLoginCodeAction",
  "signOutAction",
  "requestPasswordResetAction",
  "resetPasswordAction",
  "verifyEmailAction",
  // Public health check: anonymous visitors audit the demo dataset.
  "runAuditAction",
  // Account-level operations (session/MFA/deletion), guarded by session checks
  "verifyStepUpAction",
  "resendVerificationAction",
  "setupMfaAction",
  "enableMfaAction",
  "disableMfaAction",
  "changePasswordAction",
  "requestPasswordSetupCodeAction",
  "updateDisplayNameAction",
  "revokeAllSessionsAction",
  "deleteAccountAction",
  // Account-level legal acceptance gate (session-guarded, no tenant data)
  "acceptLegalSetAction",
  "startGoogleLinkAction",
  "unlinkGoogleAction",
  // Billing actions are intentionally reachable from read-only state so a
  // lapsed customer can pay; they are guarded by step-up instead.
  "subscribeAction",
  "requestPlanChangeAction",
  "cancelScheduledChangeAction",
  "cancelSubscriptionAction",
  "requestRefundAction",
  "recheckoutScheduledPlanAction",
  // Enforces its own `tier.reportExport` capability check (Growth+).
  "shareRecoveryReportAction",
  "pauseSendingIdentityAction",
  "disconnectGmailAction",
  "disconnectMailboxAction",
]);

interface ActionBlock {
  name: string;
  body: string;
}

function extractActions(source: string): ActionBlock[] {
  const pattern = /^export async function (\w+)\(/gm;
  const matches = [...source.matchAll(pattern)];
  return matches.map((match, index) => {
    const start = match.index ?? 0;
    const end = index + 1 < matches.length ? (matches[index + 1].index ?? source.length) : source.length;
    return { name: match[1], body: source.slice(start, end) };
  });
}

const source = fs.readFileSync(ACTIONS_PATH, "utf8");
const actions = extractActions(source);

describe("server action authorization coverage", () => {
  it("finds every exported action", () => {
    expect(actions.length).toBeGreaterThan(30);
  });

  it("defines the single tenant capability helper", () => {
    expect(source).toContain("async function requireOrgCapability(");
  });

  it("gates every tenant-mutating action", () => {
    const ungated = actions
      .filter((action) => !ALLOWED_WITHOUT_TENANT_GATE.has(action.name))
      .filter((action) => !/requireOrgCapability\(/.test(action.body))
      .map((action) => action.name);
    expect(ungated).toEqual([]);
  });

  it("gates the sensitive actions identified during the audit", () => {
    const byName = new Map(actions.map((action) => [action.name, action.body]));
    for (const [name, capability] of [
      ["disconnectAction", "disconnect"],
      ["connectByoKeyAction", "connect"],
      ["skipEventAction", "approve"],
      ["createRuleAction", "manageRules"],
      ["saveNotificationAction", "notify"],
      ["toggleAutoApproveAction", "autoApprove"],
      ["runBackfillAction", "import"],
    ] as const) {
      expect(byName.get(name), `${name} is missing`).toBeDefined();
      expect(byName.get(name), `${name} must require ${capability}`).toContain(`requireOrgCapability("${capability}")`);
    }
  });

  it("never reads a client-supplied price or amount", () => {
    for (const action of actions) {
      expect(action.body, `${action.name} must not read price from the form`).not.toMatch(/formData\.get\(\s*["'](price|amount|priceId|productId)["']/);
    }
  });

  it("gates report sharing by the reportExport capability", () => {
    const byName = new Map(actions.map((action) => [action.name, action.body]));
    expect(byName.get("shareRecoveryReportAction")).toContain("tier.reportExport");
  });

  it("keeps billing actions behind step-up", () => {
    const byName = new Map(actions.map((action) => [action.name, action.body]));
    for (const name of [
      "subscribeAction",
      "requestPlanChangeAction",
      "cancelScheduledChangeAction",
      "cancelSubscriptionAction",
      "requestRefundAction",
      "recheckoutScheduledPlanAction",
    ]) {
      expect(byName.get(name)).toContain("requireRecentStepUp(");
    }
  });

  it("keeps Google auth and account linking inside explicit server-side guards", () => {
    const byName = new Map(actions.map((action) => [action.name, action.body]));
    expect(byName.get("startGoogleSignInAction")).toContain('signIn("google"');
    expect(byName.get("completeGoogleSignupAction")).toContain("getPendingOAuth(");
    expect(byName.get("completeGoogleSignupAction")).toContain("createAccountWorkspace(");
    expect(byName.get("startGoogleLinkAction")).toContain("requireRecentStepUp(");
    expect(byName.get("unlinkGoogleAction")).toContain("requireRecentStepUp(");
    expect(byName.get("unlinkGoogleAction")).toContain("canUnlinkGoogleAccount(");
  });
});



