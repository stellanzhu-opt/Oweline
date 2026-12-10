import { NextRequest, NextResponse } from "next/server";
import { runDunningCycle } from "@/lib/dunning/engine";
import { runWeeklyDigests } from "@/lib/reports/weekly-digest";
import { deliverPendingWebhooks } from "@/lib/webhooks/dispatch";
import { isCronAuthorized, isProductionLikeRuntime } from "@/lib/cron-auth";
import { getReadyDb } from "@/db";
import {
  refreshPendingSendingDomains,
  releaseExpiredDomainReservations,
} from "@/lib/email/identity-service";
import { businessSendEnabled } from "@/lib/ops-switches";
import { drainStripeMerchantEvents } from "@/lib/stripe/merchant-events";
import { runReceivableAlerts } from "@/lib/receivables/alerts";

/**
 * Hourly cron. Production/live requires a valid CRON_SECRET.
 * Vercel Cron invokes GET; POST stays available for manual/CI triggers.
 */
export async function GET(req: NextRequest) {
  return runCron(req);
}

export async function POST(req: NextRequest) {
  return runCron(req);
}

async function runCron(req: NextRequest) {
  if (!isCronAuthorized(
    req.headers.get("authorization"),
    process.env.CRON_SECRET,
    isProductionLikeRuntime(),
  )) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  await getReadyDb();
  const stripeEvents = await drainStripeMerchantEvents();
  const summary = await runDunningCycle();
  // Retention job: at most one digest per org every 7 days, claimed atomically.
  const digests = await runWeeklyDigests();
  const alerts = await runReceivableAlerts();
  const webhooks = await deliverPendingWebhooks();
  const sendingDomains = await refreshPendingSendingDomains();
  const releasedDomains = await releaseExpiredDomainReservations();
  return NextResponse.json({
    ok: true,
    businessSending: businessSendEnabled() ? "enabled" : "disabled",
    summary,
    stripeEvents,
    digests,
    alerts,
    webhooks,
    sendingDomains,
    releasedDomains,
  });
}
