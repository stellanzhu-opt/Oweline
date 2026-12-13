import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, GitCommitHorizontal } from "lucide-react";
import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { Badge, Card } from "@/components/ui";
import { changelog } from "@/content/library";
import { getLang } from "@/i18n";

export const metadata: Metadata = { title: "Changelog", description: "Product updates, reliability fixes and roadmap decisions for Oweline.", alternates: { canonical: "/changelog" } };

export default async function ChangelogPage() {
  const lang = await getLang();
  return (
    <div className="min-h-screen bg-background">
      <SiteNav lang={lang} />
      <main id="main-content" className="pb-20 pt-32 md:pt-40">
        <section className="mx-auto max-w-[1000px] px-5 md:px-8">
          <Badge variant="softPrimary"><GitCommitHorizontal className="size-3" />{lang === "zh" ? "产品更新" : "Product updates"}</Badge>
          <h1 className="mt-5 text-4xl font-bold tracking-[-0.035em] md:text-6xl">{lang === "zh" ? "每一次改进都有记录" : "Every improvement, on the record"}</h1>
          <p className="mt-5 max-w-2xl text-base leading-7 text-muted-foreground md:text-lg">{lang === "zh" ? "真实发布记录，包括功能、修复与仍然标为路线图的能力。" : "Real release notes covering product changes, reliability fixes and capabilities that remain explicitly on the roadmap."}</p>
          <div className="relative mt-12 space-y-5 before:absolute before:bottom-6 before:left-[11px] before:top-6 before:w-px before:bg-border">
            {changelog[lang].map((entry) => (
              <Link key={entry.version} href={`/changelog/${entry.version}`} className="group relative block pl-10">
                <span className="absolute left-0 top-7 z-10 size-[23px] rounded-full border-4 border-background bg-primary shadow-sm" />
                <Card className="p-6 transition-all group-hover:-translate-y-0.5 group-hover:border-primary/30 group-hover:shadow-md">
                  <div className="flex flex-wrap items-center gap-3"><Badge variant="softPrimary">{entry.version}</Badge><span className="text-xs text-muted-foreground">{entry.date}</span></div>
                  <h2 className="mt-3 text-xl font-bold tracking-tight group-hover:text-primary">{entry.title}</h2>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">{entry.summary}</p>
                  <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-primary">{lang === "zh" ? "阅读详情" : "Read release"}<ArrowRight className="size-3.5" /></span>
                </Card>
              </Link>
            ))}
          </div>
        </section>
      </main>
      <SiteFooter lang={lang} />
    </div>
  );
}
