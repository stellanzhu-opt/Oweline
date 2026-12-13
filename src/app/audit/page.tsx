import Link from "next/link";
import { ArrowRight, CheckCircle2, ScanSearch, Share2, ShieldCheck } from "lucide-react";
import { getStripeMode } from "@/lib/stripe/provider";
import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Badge } from "@/components/ui";
import { getLang, createT, type DictKey } from "@/i18n";

export const dynamic = "force-dynamic";
export const metadata = { title: "Stripe Receivables Health Check", description: "See an example receivables health report with overdue balances, aging buckets and observed payment outcomes.", alternates: { canonical: "/audit" } };

const AUDIT_ERRORS = ["oauth_unavailable", "oauth_state", "oauth_failed", "rate_limited"] as const;

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const lang = await getLang();
  const t = createT(lang);
  const mode = getStripeMode();
  const errKey = sp.error && (AUDIT_ERRORS as readonly string[]).includes(sp.error) ? (`audit.error.${sp.error}` as DictKey) : null;

  const steps = [
    { icon: ScanSearch, title: lang === "zh" ? "使用演示数据运行" : "Run on demo data", desc: lang === "zh" ? "无需 Stripe 密钥即可查看账龄与失败付款分布。" : "No Stripe key is needed to inspect aging and failed payments." },
    { icon: ShieldCheck, title: lang === "zh" ? "查看账龄与付款证据" : "Review aging and payment evidence", desc: lang === "zh" ? "查看逾期金额分布，并了解付款记录与跟进记录的区别。" : "Inspect overdue balances and see how payment records differ from follow-up history." },
    { icon: Share2, title: lang === "zh" ? "分享报告" : "Share a report", desc: lang === "zh" ? "知道报告链接的人可访问报告，请只与获准查看的人分享。" : "Anyone with a report link can open it. Share it only with authorized people." },
  ];

  return (
    <div className="min-h-screen bg-background">
      <SiteNav lang={lang} />
      <main id="main-content" className="pb-20 pt-32 md:pt-40">
        <section className="relative overflow-hidden px-5 md:px-8">
          <div aria-hidden className="hero-grid mask-fade-top absolute inset-x-0 top-0 -z-10 h-[520px] opacity-50" />
          <div className="mx-auto grid max-w-[1200px] gap-12 lg:grid-cols-[1.05fr_.95fr] lg:items-center">
            <div>
              <Badge variant="softPrimary">{lang === "zh" ? "免费报告" : "Free report"}</Badge>
              <h1 className="mt-5 text-balance text-4xl font-bold tracking-[-0.035em] md:text-6xl">{t("audit.title")}</h1>
              <p className="mt-5 max-w-xl text-base leading-7 text-muted-foreground md:text-lg">{t("audit.p")}</p>
              <div className="mt-8 grid gap-3 sm:grid-cols-3">{steps.map((step) => (
                <div key={step.title} className="rounded-2xl border border-border bg-card/70 p-4 backdrop-blur"><span className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary"><step.icon className="size-4" /></span><p className="mt-3 text-sm font-semibold">{step.title}</p><p className="mt-1.5 text-xs leading-5 text-muted-foreground">{step.desc}</p></div>
              ))}</div>
              <p className="mt-5 text-xs text-muted-foreground">{lang === "zh" ? "演示模式无需 Stripe 密钥 · 连接真实账号时保持只读。" : "No Stripe key required for demo · Read-only when you connect."}</p>
            </div>
            <Card className="border-primary/20 shadow-xl">
              <CardHeader>
                <div className="flex items-start justify-between gap-4">
                  <div><CardTitle className="text-lg">{t("audit.cardTitle")}</CardTitle><CardDescription className="mt-2">{t("audit.descReady")}</CardDescription></div>
                  <ThemeToggle label={lang === "zh" ? "切换明暗主题" : "Toggle light and dark theme"} />
                </div>
              </CardHeader>
              <CardContent>
                {errKey && <p className="mb-4 rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-warning">{t(errKey)}</p>}
                <div className="flex flex-wrap gap-3">
                  <Link href="/audit/report/demo"><Button size="xl">{lang === "zh" ? "查看示例报告" : "View sample report"}<ArrowRight /></Button></Link>
                  <Link href="/audit/demo" className="self-center text-sm font-medium text-primary underline">
                    {lang === "zh" ? "体验应收工作台演示" : "Explore the sample workbench"}
                  </Link>
                  {mode === "live" && <a href="/api/audit/oauth/start"><Button type="button" size="xl" variant="outline">{t("audit.liveBtn")}</Button></a>}
                </div>
                {mode === "live" && <p className="mt-3 text-xs text-muted-foreground">{t("audit.liveNote")}</p>}
                <ul className="mt-6 space-y-2.5 text-sm text-muted-foreground">
                  {[t("audit.b1"), t("audit.b2"), t("audit.b3")].map((item) => <li key={item} className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />{item.replace(/^•\s*/, "")}</li>)}
                </ul>
                <p className="mt-5 border-t border-border pt-4 text-xs text-muted-foreground"><Link href="/" className="font-medium text-primary hover:underline">{t("common.back")}</Link></p>
              </CardContent>
            </Card>
          </div>
        </section>
      </main>
      <SiteFooter lang={lang} />
    </div>
  );
}
