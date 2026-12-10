"use server";

import { recordReceivablesEvent } from "@/lib/receivables-telemetry";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { getRequestIdentity } from "@/lib/security/request";
import { getReadyDb } from "@/db";

export async function recordDemoViewed() {
  await getReadyDb();
  const identity = await getRequestIdentity();
  const allowed = await consumeRateLimit(
    "receivables-demo:view", identity.ipHash ?? "unknown", { limit: 10, windowMs: 60 * 60 * 1000 },
    { failClosed: true },
  );
  if (allowed.allowed) await recordReceivablesEvent({ event: "demo_viewed", orgId: null });
}
