import { NextRequest, NextResponse } from "next/server";
import { getReadyDb } from "@/db";
import { isCronAuthorized, isProductionLikeRuntime } from "@/lib/cron-auth";
import { purgeExpiredRecords, RETENTION_DAYS } from "@/lib/retention";

/**
 * Daily retention job for operational records. The periods are defined in
 * src/lib/retention.ts so that the code and the published policy agree.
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
  const result = await purgeExpiredRecords();
  return NextResponse.json({ ok: true, retentionDays: RETENTION_DAYS, ...result });
}