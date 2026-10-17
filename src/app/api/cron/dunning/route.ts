import { NextRequest, NextResponse } from "next/server";
import { runDunningCycle } from "@/lib/dunning/engine";

/** Hourly cron. Protected by CRON_SECRET when set (Authorization: Bearer <secret>). */
export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const summary = await runDunningCycle();
  return NextResponse.json({ ok: true, summary });
}
