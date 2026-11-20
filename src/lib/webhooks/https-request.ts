import { request } from "node:https";
import { isIP } from "node:net";
import type { UrlGuardResult } from "./url-guard";

/** POST once to the checked address. Node HTTPS never follows redirects. */
export function postWebhook(
  target: Extract<UrlGuardResult, { ok: true }>,
  headers: Record<string, string>,
  body: string,
): Promise<{ ok: boolean; status: number }> {
  const url = new URL(target.url);
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  return new Promise((resolve, reject) => {
    const outgoing = request({
      protocol: "https:",
      // Connecting directly to the validated IP removes the second DNS lookup
      // and its rebinding window. TLS still verifies the original hostname.
      hostname: target.address,
      family: target.family,
      port: url.port || 443,
      servername: isIP(hostname) ? undefined : hostname,
      path: url.pathname + url.search,
      method: "POST",
      headers: { ...headers, host: url.host, "content-length": String(Buffer.byteLength(body)) },
      agent: false,
      signal: AbortSignal.timeout(5000),
    }, (response) => {
      const status = response.statusCode ?? 0;
      // No response body is needed, and destroying it bounds an untrusted
      // endpoint's response size and prevents a long-running stream.
      response.destroy();
      resolve({ ok: status >= 200 && status < 300, status });
    });
    outgoing.once("error", reject);
    outgoing.end(body);
  });
}
