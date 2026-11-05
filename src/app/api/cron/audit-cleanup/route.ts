import { NextRequest, NextResponse } from "next/server";
import { purgeExpiredAuditReports } from "@/lib/audit";
import { getReadyDb } from "@/db";
import { isCronAuthorized, isProductionLikeRuntime } from "@/lib/cron-auth";

/** Daily retention job for shareable audit reports. Vercel Cron uses GET. */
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
  const deleted = await purgeExpiredAuditReports();
  return NextResponse.json({ ok: true, deleted });
}
