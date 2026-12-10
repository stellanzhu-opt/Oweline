import { eq } from "drizzle-orm";
import Link from "next/link";
import { db, getReadyDb } from "@/db";
import { invoices, orgs, stripeConnections } from "@/db/schema";
import { getLang } from "@/i18n";
import { requireLegalAcceptance } from "@/lib/security/authz";
import { buildWeeklyDigest, formatDigestSummary } from "@/lib/reports/weekly-digest";
import { formatMoney } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function WeeklyPreviewPage() {
  await getReadyDb();
  const { user } = await requireLegalAcceptance();
  const zh = await getLang() === "zh";
  const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.ownerUserId, user.id)).limit(1);
  if (!org) return null;
  const currencies = await db.selectDistinct({ currency: invoices.currency }).from(invoices)
    .innerJoin(stripeConnections, eq(stripeConnections.id, invoices.connectionId))
    .where(eq(stripeConnections.orgId, org.id)).orderBy(invoices.currency);
  const now = new Date();
  const digests = await Promise.all((currencies.length ? currencies : [{ currency: "usd" }])
    .map(({ currency }) => buildWeeklyDigest(org.id, now, currency)));
  return <main className="space-y-4">
    <Link href="/dashboard/notifications" className="underline">{zh ? "返回内部提醒" : "Back to internal notifications"}</Link>
    <h1 className="text-2xl font-semibold">{zh ? "每周健康报告预览" : "Weekly health report preview"}</h1>
    {digests.map((digest) => <section className="space-y-2 rounded-lg border p-4" key={digest.currency}>
      <h2 className="text-lg font-medium">{digest.currency?.toUpperCase()}</h2>
      <p className="whitespace-pre-line text-sm">{formatDigestSummary(digest, (amount) => formatMoney(amount, digest.currency ?? "usd"))}</p>
    </section>)}
  </main>;
}
