import { NextRequest, NextResponse } from "next/server";
import { getDevSystemMail, isDevSystemMailAvailable } from "@/lib/email/system-mail";

export async function GET(req: NextRequest) {
  if (!isDevSystemMailAvailable()) return NextResponse.json({ error: "not found" }, { status: 404 });
  const host = req.headers.get("host")?.split(":")[0] ?? "";
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  return NextResponse.json({
    messages: getDevSystemMail().map(({ id, template, createdAt }) => ({
      id,
      template,
      createdAt,
    })),
  });
}
