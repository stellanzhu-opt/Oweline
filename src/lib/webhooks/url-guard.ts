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
    if (ip.includes("%")) return true; // interface-scoped destinations are never public
    // URL canonicalization also converts dotted IPv4 mappings to hexadecimal.
    const normalized = new URL(`https://[${ip}]/`).hostname.slice(1, -1);
    const mapped = normalized.match(/^::ffff:([\da-f]+):([\da-f]+)$/);
    if (mapped) {
      const high = parseInt(mapped[1], 16);
      const low = parseInt(mapped[2], 16);
      return isForbiddenIp(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`);
    }
    // Only global unicast destinations are eligible. This also excludes
    // compatible IPv4, multicast, site-local and other special-use ranges.
    const first = parseInt(normalized.split(":")[0], 16);
    return first < 0x2000 || first > 0x3fff || Number.isNaN(first);
  }
  return true; // not a valid IP → fail closed
}

export type UrlGuardResult =
  | { ok: true; url: string; address: string; family: 4 | 6 }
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

  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith(".localhost") || hostname.endsWith(".local") || hostname.endsWith(".internal")) {
    return { ok: false, reason: "host_not_allowed" };
  }

  const literalFamily = isIP(hostname);
  if (literalFamily === 4 || literalFamily === 6) {
    return isForbiddenIp(hostname)
      ? { ok: false, reason: "private_address" }
      : { ok: true, url: url.toString(), address: hostname, family: literalFamily };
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
  // The origin may have no IPv6 route even when DNS returns AAAA first.
  const address = (addresses.find((entry) => isIP(entry.address) === 4) ?? addresses[0]).address;
  return { ok: true, url: url.toString(), address, family: isIP(address) as 4 | 6 };
}
