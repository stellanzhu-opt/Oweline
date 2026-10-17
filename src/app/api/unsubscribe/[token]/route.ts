import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { suppressionList } from "@/db/schema";
import { verifyToken } from "@/lib/crypto";

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const payload = verifyToken<{ email: string; orgId: string }>(token);
  if (!payload) return new NextResponse("Invalid or expired unsubscribe link.", { status: 400 });
  await db.insert(suppressionList).values({ orgId: payload.orgId, email: payload.email, reason: "unsubscribed" });
  return new NextResponse(
    `<html><body style="font-family:sans-serif;text-align:center;padding:64px"><h2>You're unsubscribed</h2><p>${payload.email} will no longer receive payment reminders for this account.</p></body></html>`,
    { headers: { "content-type": "text/html" } }
  );
}
