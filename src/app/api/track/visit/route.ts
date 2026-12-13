import { NextRequest, NextResponse } from "next/server";
import { db, getReadyDb } from "@/db";
import { siteVisits } from "@/db/schema";
import { hashIdentifier } from "@/lib/crypto";
import { clientIpFromHeaders } from "@/lib/security/request";
import { isPublicVisitPath } from "@/lib/public-pages";

const CLASSES = new Set(["direct", "search", "social", "other"]);

/** Write-only visit beacon. Never echoes data; failures are silently ignored. */
export async function POST(req: NextRequest) {
  let referrerDomain: string | null = null;
  let referrerClass: string = "other";
  try {
    const body = (await req.json()) as {
      path?: unknown;
      visitorId?: unknown;
      visitSessionId?: unknown;
      referrerDomain?: unknown;
      referrerClass?: unknown;
    };
    const path = isPublicVisitPath(body.path) ? body.path : null;
    const visitorId = typeof body.visitorId === "string" ? body.visitorId.slice(0, 64) : null;
    const visitSessionId = typeof body.visitSessionId === "string" ? body.visitSessionId.slice(0, 64) : null;
    if (!path || !visitorId || !visitSessionId) return new NextResponse(null, { status: 204 });
    referrerDomain = typeof body.referrerDomain === "string" ? body.referrerDomain.slice(0, 200) : null;
    referrerClass = typeof body.referrerClass === "string" && CLASSES.has(body.referrerClass) ? body.referrerClass : "other";

    const country = req.headers.get("cf-ipcountry") ?? req.headers.get("x-vercel-ip-country") ?? null;
    const ip = clientIpFromHeaders(req.headers);
    const ua = req.headers.get("user-agent") ?? "";

    await getReadyDb();
    await db.insert(siteVisits).values({
      visitorId,
      visitSessionId,
      path,
      referrerDomain,
      referrerClass,
      country,
      ipHash: hashIdentifier(`ip:${ip}`),
      uaHash: hashIdentifier(`ua:${ua.slice(0, 512)}`),
    });
  } catch {
    // Analytics must never break the page.
  }
  const res = new NextResponse(null, { status: 204 });
  // Persist referrer attribution for 30 min so signup actions can read it.
  res.cookies.set("cr_signup_attr", JSON.stringify({ c: referrerClass, d: referrerDomain ?? "" }), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 30 * 60,
  });
  return res;
}
