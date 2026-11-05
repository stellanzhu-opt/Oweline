import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * Outbound webhook URL guard. We never fetch a customer-supplied host that
 * resolves to a private address — that would turn the delivery worker into an
 * SSRF proxy for the internal network.
 */

const BLOCKED_HOSTNAMES = new Set(["localhost", "localhost.localdomain", "metadata.google.internal"]);

export function isForbiddenIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) {
    const parts = ip.split(".").map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 0) return true;
    if (a === 192 && b === 168) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    const normalized = ip.toLowerCase();
    if (normalized === "::1" || normalized === "::") return true;
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true; // unique local
    if (normalized.startsWith("fe8") || normalized.startsWith("fe9") || normalized.startsWith("fea") || normalized.startsWith("feb")) return true; // link-local
    if (normalized.startsWith("::ffff:")) return isForbiddenIp(normalized.slice(7)); // IPv4-mapped
    return false;
  }
  return true; // not a valid IP → fail closed
}

export type UrlGuardResult =
  | { ok: true; url: string }
  | { ok: false; reason: "invalid_url" | "https_required" | "credentials_not_allowed" | "host_not_allowed" | "private_address" | "dns_failed" };

export async function validateWebhookUrl(
  raw: string,
  resolve: (hostname: string) => Promise<{ address: string }[]> = async (hostname) =>
    lookup(hostname, { all: true, verbatim: true }),
): Promise<UrlGuardResult> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: "invalid_url" };
  }
  if (url.protocol !== "https:") return { ok: false, reason: "https_required" };
  if (url.username || url.password) return { ok: false, reason: "credentials_not_allowed" };

  const hostname = url.hostname.toLowerCase();
  if (BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith(".localhost") || hostname.endsWith(".local") || hostname.endsWith(".internal")) {
    return { ok: false, reason: "host_not_allowed" };
  }

  if (isIP(hostname)) {
    return isForbiddenIp(hostname) ? { ok: false, reason: "private_address" } : { ok: true, url: url.toString() };
  }

  let addresses: { address: string }[];
  try {
    addresses = await resolve(hostname);
  } catch {
    return { ok: false, reason: "dns_failed" };
  }
  if (addresses.length === 0) return { ok: false, reason: "dns_failed" };
  if (addresses.some((entry) => isForbiddenIp(entry.address))) {
    return { ok: false, reason: "private_address" };
  }
  return { ok: true, url: url.toString() };
}
