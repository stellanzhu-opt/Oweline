import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { suppressionList } from "@/db/schema";
import { verifyToken } from "@/lib/crypto";
import { getLang, createT } from "@/i18n";

function page(title: string, body: string, extra = "") {
  return `<html><body style="font-family:sans-serif;text-align:center;padding:64px"><h2>${title}</h2><p>${body}</p>${extra}</body></html>`;
}

/**
 * GET renders a confirmation page ONLY. Mail scanners prefetch every link in
 * an email, so a state-changing bare GET would let a scanner unsubscribe the
 * recipient. The actual unsubscribe requires this POST (button on the page).
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const payload = verifyToken<{ email: string; orgId: string }>(token);
  const lang = await getLang();
  const t = createT(lang);
  if (!payload) return new NextResponse(t("unsub.invalid"), { status: 400 });
  const form = `<form method="post" action="/api/unsubscribe/${token}"><button type="submit" style="padding:10px 20px;border-radius:6px;border:none;background:#4f46e5;color:#fff;cursor:pointer">${t("unsub.confirmBtn")}</button></form>`;
  return new NextResponse(page(t("unsub.confirmTitle"), t("unsub.confirmBody", { email: payload.email }), form), {
    headers: { "content-type": "text/html" },
  });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const payload = verifyToken<{ email: string; orgId: string }>(token);
  const lang = await getLang();
  const t = createT(lang);
  if (!payload) return new NextResponse(t("unsub.invalid"), { status: 400 });
  await db.insert(suppressionList).values({ orgId: payload.orgId, email: payload.email, reason: "unsubscribed" });
  return new NextResponse(page(t("unsub.doneTitle"), t("unsub.doneBody", { email: payload.email })), {
    headers: { "content-type": "text/html" },
  });
}