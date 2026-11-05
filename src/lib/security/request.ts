import { headers } from "next/headers";
import { hashIdentifier } from "@/lib/crypto";

function trustedProxyHeadersEnabled(): boolean {
  return process.env.TRUST_PROXY_HEADERS === "1";
}

export function clientIpFromHeaders(input: Headers): string {
  if (!trustedProxyHeadersEnabled()) return "local";
  return (
    input.get("cf-connecting-ip")?.trim()
    || input.get("x-real-ip")?.trim()
    || input.get("x-forwarded-for")?.split(",")[0]?.trim()
    || "unknown"
  );
}

export async function getRequestIdentity() {
  const input = await headers();
  const ip = clientIpFromHeaders(input);
  const userAgent = input.get("user-agent") ?? "";
  return {
    ip,
    ipHash: hashIdentifier(`ip:${ip}`),
    userAgentHash: hashIdentifier(`ua:${userAgent.slice(0, 512)}`),
  };
}

export function signupAttributionFromHeaders(input: Headers) {
  return {
    country:
      input.get("cf-ipcountry")?.trim()?.slice(0, 8)
      || input.get("x-vercel-ip-country")?.trim()?.slice(0, 8)
      || null,
  };
}

export async function getSignupAttribution() {
  const h = await headers();
  return signupAttributionFromHeaders(h);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function readSignupReferrerCookie(cookieStore: any): Promise<string | null> {
  try {
    const raw = (await cookieStore.get("cr_signup_attr"))?.value;
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { d?: unknown };
    return typeof parsed.d === "string" && parsed.d ? parsed.d.slice(0, 255) : null;
  } catch {
    return null;
  }
}
