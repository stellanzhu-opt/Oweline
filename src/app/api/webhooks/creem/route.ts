import { NextRequest, NextResponse } from "next/server";
import { handleCreemEvent, type CreemEventInput } from "@/lib/billing/creem-events";
import { verifyCreemSignature } from "@/lib/billing/creem";
import { readCappedBody } from "@/lib/security/http";

/**
 * Creem merchant-of-record webhook. Subscription and checkout events are the
 * authoritative source for plans_billing. Signature verification uses the
 * creem-signature HMAC-SHA256 hex header; events are idempotent by id.
 */
export async function POST(req: NextRequest) {
  const secret = process.env.CREEM_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "webhook not configured" }, { status: 404 });
  }
  let raw: string;
  try {
    raw = await readCappedBody(req, 1024 * 1024);
  } catch {
    return NextResponse.json({ error: "payload too large" }, { status: 413 });
  }
  if (!verifyCreemSignature(raw, req.headers.get("creem-signature"), secret)) {
    return NextResponse.json({ error: "invalid_signature" }, { status: 400 });
  }
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }
  if (typeof parsed.id !== "string" || typeof parsed.eventType !== "string") {
    return NextResponse.json({ error: "invalid_event" }, { status: 400 });
  }
  const event: CreemEventInput = {
    id: parsed.id,
    eventType: parsed.eventType,
    object: (parsed.object && typeof parsed.object === "object" ? parsed.object : {}) as Record<string, unknown>,
  };
  const result = await handleCreemEvent(event);
  return NextResponse.json(result, { status: result.ok ? 200 : 422 });
}
