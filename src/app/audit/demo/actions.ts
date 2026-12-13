"use server";

import { recordReceivablesEvent, type PublicExperienceEvent } from "@/lib/receivables-telemetry";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { getRequestIdentity } from "@/lib/security/request";
import { getReadyDb } from "@/db";

const allowedEvents: ReadonlySet<string> = new Set<PublicExperienceEvent>([
  "demo_viewed", "hero_demo_clicked", "hero_signup_clicked", "product_demo_scenario_changed",
]);

export async function recordPublicExperience(event: PublicExperienceEvent) {
  if (typeof event !== "string" || !allowedEvents.has(event)) return;
  await getReadyDb();
  const identity = await getRequestIdentity();
  const allowed = await consumeRateLimit(
    `receivables-public:${event}`, identity.ipHash ?? "unknown", { limit: 10, windowMs: 60 * 60 * 1000 },
    { failClosed: true },
  );
  if (allowed.allowed) await recordReceivablesEvent({ event, orgId: null });
}
