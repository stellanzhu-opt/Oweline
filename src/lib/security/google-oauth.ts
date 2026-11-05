import { headers } from "next/headers";
import { getToken, type JWT } from "next-auth/jwt";
import { isValidPendingOAuth, type PendingOAuthState } from "./oauth";

export const GOOGLE_LINK_COOKIE = "cr_google_link";

export function isGoogleOAuthConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.AUTH_GOOGLE_ID?.trim() && env.AUTH_GOOGLE_SECRET?.trim());
}

function authSecret(): string | undefined {
  return process.env.AUTH_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim();
}

function secureSessionCookie(): boolean {
  const url = process.env.AUTH_URL || process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_APP_URL || "";
  return url.startsWith("https://") || (!url && process.env.NODE_ENV === "production");
}

export async function getAuthJwt(): Promise<JWT | null> {
  const secret = authSecret();
  if (!secret) return null;
  const secureCookie = secureSessionCookie();
  return getToken({
    req: { headers: await headers() },
    secret,
    secureCookie,
    cookieName: secureCookie ? "__Secure-authjs.session-token" : "authjs.session-token",
  });
}

export async function getPendingOAuth(): Promise<PendingOAuthState | null> {
  const token = await getAuthJwt();
  const pending = token?.pendingOAuth;
  return isValidPendingOAuth(pending) ? pending : null;
}
