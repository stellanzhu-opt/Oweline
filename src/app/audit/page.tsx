import Link from "next/link";
import { CheckCircle2, ArrowRight } from "lucide-react";
import { runAuditAction } from "@/app/actions";
import { getReadyDb } from "@/db";
import { getDemoOrg } from "@/lib/audit";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import { LanguageToggle } from "@/components/language-toggle";
import { getLang, createT } from "@/i18n";

export const dynamic = "force-dynamic";

export default async function AuditPage() {
  await getReadyDb();
  const org = await getDemoOrg();
  const lang = await getLang();
  const t = createT(lang);
  return (
    <main className="relative mx-auto max-w-2xl px-6 py-16">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[30rem] bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,#e0e7ff,transparent_70%)]" />
      <div className="absolute right-6 top-6"><LanguageToggle current={lang} /></div>
      <Link href="/" className="text-sm text-muted-foreground hover:text-foreground">{t("common.back")}</Link>
      <h1 className="mt-4 text-3xl font-bold tracking-tight">{t("audit.title")}</h1>
      <p className="mt-3 text-muted-foreground">{t("audit.p")}</p>
      <Card className="mt-8 shadow-sm">
        <CardHeader>
          <CardTitle>{t("audit.cardTitle")}</CardTitle>
          <CardDescription>{org ? t("audit.descReady") : t("audit.descInit")}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center gap-3">
            <form action={runAuditAction}>
              <Button type="submit" size="lg" disabled={!org}>{t("audit.submit")}<ArrowRight /></Button>
            </form>
            <a href="/api/audit/oauth/start">
              <Button size="lg" variant="outline">Use your own Stripe data (read-only)</Button>
            </a>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Live mode only: connects your Stripe account read-only, no signup. Demo option below uses built-in sample data.</p>
          <ul className="mt-5 space-y-2.5 text-sm text-muted-foreground">
            {[t("audit.b1"), t("audit.b2"), t("audit.b3")].map((b) => (
              <li key={b} className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                <span>{b.replace(/^•\s*/, "")}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </main>
  );
}

