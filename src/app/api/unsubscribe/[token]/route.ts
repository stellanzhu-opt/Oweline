import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { suppressionList } from "@/db/schema";
import { verifyToken } from "@/lib/crypto";
import { escapeHtml } from "@/lib/email/templates";
import { getLang, createT } from "@/i18n";
import { and, eq } from "drizzle-orm";

function page(title: string, body: string, extra = "") {
  return `<html><body style="font-family:sans-serif;text-align:center;padding:64px"><h2>${title}</h2><p>${body}</p>${extra}</body></html>`;
}

type UnsubscribePayload = { email: string; orgId: string; type?: string };

function validPayload(token: string): UnsubscribePayload | null {
  const payload = verifyToken<UnsubscribePayload>(token);
  return payload
    && typeof payload.email === "string"
    && typeof payload.orgId === "string"
    && (payload.type === undefined || payload.type === "unsubscribe")
    ? payload
    : null;
}

/**
 * GET renders a confirmation page ONLY. Mail scanners prefetch every link in
 * an email, so a state-changing bare GET would let a scanner unsubscribe the
 * recipient. The actual unsubscribe requires this POST (button on the page).
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const payload = validPayload(token);
  const lang = await getLang();
  const t = createT(lang);
  if (!payload) return new NextResponse(t("unsub.invalid"), { status: 400 });
  const form = `<form method="post" action="/api/unsubscribe/${token}"><button type="submit" style="padding:10px 20px;border-radius:6px;border:none;background:#4f46e5;color:#fff;cursor:pointer">${t("unsub.confirmBtn")}</button></form>`;
  return new NextResponse(page(t("unsub.confirmTitle"), t("unsub.confirmBody", { email: escapeHtml(payload.email) }), form), {
    headers: { "content-type": "text/html", "cache-control": "no-store" },
  });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const payload = validPayload(token);
  const lang = await getLang();
  const t = createT(lang);
  if (!payload) return new NextResponse(t("unsub.invalid"), { status: 400 });
  const email = payload.email.trim().toLowerCase();
  const [existing] = await db
    .select({ id: suppressionList.id })
    .from(suppressionList)
    .where(and(eq(suppressionList.orgId, payload.orgId), eq(suppressionList.email, email)))
    .limit(1);
  if (!existing) {
    await db.insert(suppressionList).values({ orgId: payload.orgId, email, reason: "unsubscribed" });
  }
  return new NextResponse(page(t("unsub.doneTitle"), t("unsub.doneBody", { email: escapeHtml(payload.email) })), {
    headers: { "content-type": "text/html", "cache-control": "no-store" },
  });
}
