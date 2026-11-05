import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db, getReadyDb } from "@/db";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "no-store, max-age=0",
  "X-Robots-Tag": "noindex, nofollow",
};

/**
 * Liveness/readiness probe. It must stay cheap enough for Nginx and an
 * external uptime monitor to call every minute.
 */
export async function GET() {
  try {
    await getReadyDb();
    await db.execute(sql`select 1`);
    return NextResponse.json(
      {
        status: "ok",
        service: "oweline-web",
        version: process.env.APP_VERSION?.trim() || "dev",
        db: "ok",
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    console.error("[health] database check failed", error);
    return NextResponse.json(
      {
        status: "unhealthy",
        service: "oweline-web",
        version: process.env.APP_VERSION?.trim() || "dev",
        db: "unavailable",
      },
      { status: 503, headers: NO_STORE },
    );
  }
}
