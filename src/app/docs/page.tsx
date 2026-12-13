import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BookOpen, Clock3, CreditCard, FileText, Mail, ShieldCheck, Zap } from "lucide-react";
import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { Badge, Card } from "@/components/ui";
import { docs } from "@/content/library";
import { getLang } from "@/i18n";

export const metadata: Metadata = {
  title: "Stripe Receivables Workflow Documentation",
  description: "Learn how to connect Stripe read-only, review receivables events and configure invoice follow-up and approval workflows.",
  alternates: { canonical: "/docs" },
};

const GROUP_ICONS = [Zap, CreditCard, BookOpen, FileText, Mail, ShieldCheck];

export default async function DocsPage() {
  const lang = await getLang();
  const groups = docs[lang];
  const heading = lang === "zh" ? "Oweline 使用文档" : "Oweline documentation";
  const description = lang === "zh" ? "查找 Stripe 只读连接、发票跟进、审批和账户权限的操作说明。" : "Find setup and operating instructions for read-only Stripe access, invoice follow-up, approvals and account permissions.";
  return (
    <div className="min-h-screen bg-background">
      <SiteNav lang={lang} />
      <main id="main-content" className="pb-20 pt-32 md:pt-40">
        <section className="relative overflow-hidden px-5 md:px-8">
          <div aria-hidden className="hero-grid mask-fade-top absolute inset-x-0 top-0 -z-10 h-[500px] opacity-50" />
          <div className="mx-auto max-w-[1200px]">
            <Badge variant="softPrimary">{lang === "zh" ? "帮助中心" : "Help center"}</Badge>
            <h1 className="mt-5 max-w-3xl text-balance text-4xl font-bold tracking-[-0.035em] md:text-6xl">{heading}</h1>
            <p className="mt-5 max-w-2xl text-base leading-7 text-muted-foreground md:text-lg">{description}</p>
          </div>
        </section>
        <section className="mx-auto mt-14 max-w-[1200px] px-5 md:px-8">
          <div className="grid gap-10 lg:grid-cols-[240px_1fr]">
            <aside className="hidden lg:block">
              <nav className="sticky top-28 rounded-2xl border border-border bg-card p-3">
                {groups.map((group, index) => { const Icon = GROUP_ICONS[index]; return (
                  <a key={group.id} href={`#${group.id}`} className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"><Icon className="size-4 text-primary" />{group.title}</a>
                ); })}
              </nav>
            </aside>
            <div className="space-y-10">
              {groups.map((group, groupIndex) => { const Icon = GROUP_ICONS[groupIndex]; return (
                <section key={group.id} id={group.id} className="scroll-mt-28">
                  <div className="flex items-start gap-3"><span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Icon className="size-4" /></span><div><h2 className="text-xl font-bold tracking-tight">{group.title}</h2><p className="mt-1 text-sm text-muted-foreground">{group.description}</p></div></div>
                  <div className="mt-5 grid gap-3 sm:grid-cols-2">
                    {group.items.map((item) => (
                      <Link key={item.slug} href={`/docs/${group.id}/${item.slug}`}>
                        <Card className="group h-full p-5 transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md">
                          <p className="font-semibold group-hover:text-primary">{item.title}</p>
                          <p className="mt-2 text-sm leading-6 text-muted-foreground">{item.summary}</p>
                          <p className="mt-4 flex items-center gap-1.5 text-[11px] text-muted-foreground"><Clock3 className="size-3" />{item.minutes} min<ArrowRight className="ml-auto size-3.5 opacity-0 transition-opacity group-hover:opacity-100" /></p>
                        </Card>
                      </Link>
                    ))}
                  </div>
                </section>
              ); })}
            </div>
          </div>
        </section>
      </main>
      <SiteFooter lang={lang} />
    </div>
  );
}
