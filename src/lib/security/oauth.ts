import { isPlausibleEmail, normalizeEmail } from "./identity";

export type PendingOAuthKind = "signup" | "login" | "mfa" | "conflict";

export interface PendingOAuthState {
  kind: PendingOAuthKind;
  email: string;
  providerAccountId: string;
  expiresAt: number;
  userId?: string;
  challengeToken?: string;
  error?: string;
  name?: string | null;
  scope?: string | null;
}

export interface GoogleIdentity {
  provider: "google";
  providerAccountId: string;
  email: string;
  name: string | null;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
}

/** Validate the provider payload before it can influence an account decision. */
export function getGoogleIdentity(accountInput: unknown, profileInput: unknown): GoogleIdentity | null {
  const account = record(accountInput);
  const profile = record(profileInput);
  if (!account || !profile || account.provider !== "google") return null;
  const providerAccountId = typeof account.providerAccountId === "string"
    ? account.providerAccountId.trim()
    : "";
  const sub = typeof profile.sub === "string" ? profile.sub.trim() : "";
  if (!providerAccountId || !sub || providerAccountId !== sub) return null;
  if (profile.email_verified !== true) return null;
  const email = normalizeEmail(typeof profile.email === "string" ? profile.email : "");
  if (!isPlausibleEmail(email)) return null;
  const name = typeof profile.name === "string" && profile.name.trim()
    ? profile.name.trim().slice(0, 200)
    : null;
  return { provider: "google", providerAccountId, email, name };
}

export function isValidPendingOAuth(value: unknown, now = Date.now()): value is PendingOAuthState {
  const pending = record(value);
  if (!pending) return false;
  if (!["signup", "login", "mfa", "conflict"].includes(String(pending.kind))) return false;
  const isUnverifiedConflict = pending.kind === "conflict" && pending.error === "google_unverified";
  if (typeof pending.email !== "string" || (!isUnverifiedConflict && !isPlausibleEmail(pending.email))) return false;
  if (typeof pending.providerAccountId !== "string" || !pending.providerAccountId.trim()) return false;
  if (typeof pending.expiresAt !== "number" || !Number.isFinite(pending.expiresAt) || pending.expiresAt <= now) return false;
  if ((pending.kind === "login" || pending.kind === "mfa") && (typeof pending.userId !== "string" || !pending.userId)) return false;
  if (pending.kind === "mfa" && (typeof pending.challengeToken !== "string" || !pending.challengeToken)) return false;
  if (pending.kind === "conflict" && (typeof pending.error !== "string" || !pending.error)) return false;
  return true;
}

const SAFE_OAUTH_ERRORS = new Set([
  "google_unverified",
  "google_account_exists",
  "google_account_disabled",
  "google_link_failed",
  "google_email_mismatch",
  "google_already_linked",
]);

/** Resolve a pending OAuth token to a fixed internal route. Never accept a URL. */
export function pendingOAuthPath(pending: PendingOAuthState | null): string {
  if (!pending) return "/login?error=google_pending";
  if (pending.kind === "signup") return "/signup/complete?oauth=1";
  if (pending.kind === "mfa") return "/login/mfa";
  if (pending.kind === "login") return "/dashboard";
  const code = pending.error && SAFE_OAUTH_ERRORS.has(pending.error)
    ? pending.error
    : "google_failed";
  return `/login?error=${code}`;
}

export function canUnlinkGoogleAccount(input: {
  passwordHash: string | null;
  otherLinkedProviders: number;
}): boolean {
  return Boolean(input.passwordHash) || input.otherLinkedProviders > 0;
}
