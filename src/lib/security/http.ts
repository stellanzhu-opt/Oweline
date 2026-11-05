import { getAppUrl } from "@/lib/app-url";

export function isSameOriginRequest(req: Request): boolean {
  const origin = req.headers.get("origin");
  const fetchSite = req.headers.get("sec-fetch-site");
  if (origin) {
    try {
      return new URL(origin).origin === new URL(getAppUrl()).origin;
    } catch {
      return false;
    }
  }
  return !fetchSite || fetchSite === "same-origin" || fetchSite === "none";
}

export async function readCappedBody(req: Request, maxBytes = 1024 * 1024): Promise<string> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error("payload_too_large");
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) throw new Error("payload_too_large");
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function securityErrorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : "request_failed";
  return { error: message === "payload_too_large" ? "payload too large" : "request rejected", status: message === "payload_too_large" ? 413 : 400 };
}
