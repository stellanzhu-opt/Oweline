import Link from "next/link";
import { CheckCircle2, ArrowRight } from "lucide-react";
import { runAuditAction } from "@/app/actions";
import { getReadyDb } from "@/db";
import { getDemoOrg } from "@/lib/audit";
import { getStripeMode } from "@/lib/stripe/provider";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import { LanguageToggle } from "@/components/language-toggle";
import { getLang, createT, type DictKey } from "@/i18n";

export const dynamic = "force-dynamic";

const OAUTH_ERRORS = ["oauth_unavailable", "oauth_state", "oauth_failed"] as const;

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await getReadyDb();
  const sp = await searchParams;
  const org = await getDemoOrg();
  const lang = await getLang();
  const t = createT(lang);
  const mode = getStripeMode();
  const errKey = sp.error && (OAUTH_ERRORS as readonly string[]).includes(sp.error) ? (`audit.error.${sp.error}` as DictKey) : null;
  return (
    <main className="relative mx-auto max-w-2xl px-6 py-16">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[30rem] bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,#e0e7ff,transparent_70%)]" />
      <div className="absolute right-6 top-6"><LanguageToggle current={lang} /></div>
      <Link href="/" className="text-sm text-muted-foreground hover:text-foreground">{t("common.back")}</Link>
      <h1 className="mt-4 text-3xl font-bold tracking-tight">{t("audit.title")}</h1>
      <p className="mt-3 text-muted-foreground">{t("audit.p")}</p>
      {errKey && (
        <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">{t(errKey)}</p>
      )}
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
            {mode === "live" && (
              <a href="/api/audit/oauth/start">
                <Button size="lg" variant="outline">{t("audit.liveBtn")}</Button>
              </a>
            )}
          </div>
          {mode === "live" && (
            <p className="mt-2 text-xs text-muted-foreground">{t("audit.liveNote")}</p>
          )}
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