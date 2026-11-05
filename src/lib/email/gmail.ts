export const GMAIL_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/gmail.send",
] as const;

export const GMAIL_CALLBACK_PATH = "/api/mail/google/callback";

export function buildGmailConsentUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  loginHint: string;
}): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", GMAIL_SCOPES.join(" "));
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("include_granted_scopes", "true");
  url.searchParams.set("state", input.state);
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("login_hint", input.loginHint);
  return url.toString();
}

export function classifyGmailFailure(input: {
  status: number;
  retryAfterSeconds?: number;
}):
  | { state: "refresh_required"; retryable: false }
  | { state: "provider_blocked"; retryable: false }
  | { state: "rate_limited"; retryable: true; retryAfterSeconds: number }
  | { state: "unknown"; retryable: false } {
  if (input.status === 401) return { state: "refresh_required", retryable: false };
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

export function gmailFromReady(input: {
  status: string;
  fromValidatedAt: Date | string | null | undefined;
}): boolean {
  return input.status === "active" && Boolean(input.fromValidatedAt);
}

export function gmailCapabilities() {
  return {
    deliveryEvents: false as const,
    complaintEvents: false as const,
    sentCopy: true,
    readReplies: false as const,
  };
}
