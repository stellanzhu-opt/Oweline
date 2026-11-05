export const GRAPH_SCOPES = [
  "openid",
  "profile",
  "email",
  "offline_access",
  "User.Read",
  "https://graph.microsoft.com/Mail.Send",
] as const;

export const MICROSOFT_CALLBACK_PATH = "/api/mail/microsoft/callback";

export function buildMicrosoftConsentUrl(input: {
  clientId: string;
  tenant: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  loginHint: string;
  nonce: string;
}): string {
  const tenant = input.tenant.trim() || "common";
  const url = new URL(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/authorize`);
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_mode", "query");
  url.searchParams.set("scope", GRAPH_SCOPES.join(" "));
  url.searchParams.set("state", input.state);
  url.searchParams.set("nonce", input.nonce);
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("login_hint", input.loginHint);
  url.searchParams.set("prompt", "select_account");
  return url.toString();
}

export function classifyGraphFailure(input: {
  status: number;
  retryAfterSeconds?: number;
}):
  | { state: "reauth_required"; retryable: false }
  | { state: "provider_blocked"; retryable: false }
  | { state: "rate_limited"; retryable: true; retryAfterSeconds: number }
  | { state: "unknown"; retryable: false } {
  if (input.status === 401) return { state: "reauth_required", retryable: false };
  if (input.status === 403 || input.status === 404) {
    return { state: "provider_blocked", retryable: false };
  }
  if (input.status === 429) {
    return {
      state: "rate_limited",
      retryable: true,
      retryAfterSeconds: Math.max(1, input.retryAfterSeconds ?? 60),
    };
  }
  return { state: "unknown", retryable: false };
}

export function graphFromReady(input: {
  status: string;
  fromValidatedAt: Date | string | null | undefined;
}): boolean {
  return input.status === "active" && Boolean(input.fromValidatedAt);
}

export function graphCapabilities() {
  return {
    deliveryEvents: false as const,
    complaintEvents: false as const,
    sentCopy: true,
    readReplies: false as const,
  };
}

export function pickMicrosoftPrimaryEmail(input: {
  mail?: string | null;
  userPrincipalName?: string | null;
}): string | null {
  const mail = input.mail?.trim().toLowerCase();
  if (mail && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) return mail;
  const upn = input.userPrincipalName?.trim().toLowerCase();
  if (upn && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(upn)) return upn;
  return null;
}
