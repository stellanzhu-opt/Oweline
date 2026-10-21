import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarDays, Clock3 } from "lucide-react";
import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { Badge, Button } from "@/components/ui";
import { playbooks } from "@/content/library";
import { getLang } from "@/i18n";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const lang = await getLang();
  const item = playbooks[lang].find((entry) => entry.slug === slug);
  return item ? { title: item.title, description: item.summary, alternates: { canonical: `/playbooks/${slug}` } } : {};
}

export function generateStaticParams() {
  return ["en", "zh"].flatMap((lang) => playbooks[lang as "en" | "zh"].map((item) => ({ slug: item.slug })));
}

export default async function PlaybookPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const lang = await getLang();
  const item = playbooks[lang].find((entry) => entry.slug === slug);
  if (!item) notFound();
  return (
    <div className="min-h-screen bg-background">
      <SiteNav lang={lang} />
      <main id="main-content" className="pb-20 pt-32 md:pt-40">
        <article className="mx-auto max-w-3xl px-5 md:px-8">
          <Link href="/playbooks" className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" />{lang === "zh" ? "全部实战手册" : "All playbooks"}</Link>
          <Badge variant="softPrimary" className="mt-6">{item.category}</Badge>
          <h1 className="mt-4 text-balance text-4xl font-bold tracking-[-0.035em] md:text-5xl">{item.title}</h1>
          <p className="mt-4 text-lg leading-8 text-muted-foreground">{item.summary}</p>
          <div className="mt-5 flex gap-5 border-b border-border pb-6 text-xs text-muted-foreground"><span className="flex items-center gap-1.5"><CalendarDays className="size-3.5" />{item.date}</span><span className="flex items-center gap-1.5"><Clock3 className="size-3.5" />{item.minutes} min read</span></div>
          <div className="mt-9 space-y-9">{item.sections.map((part) => <section key={part.heading}><h2 className="text-2xl font-bold tracking-tight">{part.heading}</h2>{part.paragraphs.map((paragraph) => <p key={paragraph} className="mt-4 text-[15px] leading-8 text-muted-foreground">{paragraph}</p>)}</section>)}</div>
          <div className="mt-14 rounded-2xl border border-primary/20 bg-primary/5 p-6"><h2 className="text-xl font-bold">{lang === "zh" ? "用你的数据运行这套剧本" : "Run this playbook on your data"}</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">{lang === "zh" ? "先免费检查应收账龄和失败付款分布，再决定哪些规则值得调整。" : "Start with a free health check to see aging and failure distribution before changing rules."}</p><Link href="/audit" className="mt-5 inline-block"><Button>{lang === "zh" ? "运行免费检查" : "Run free health check"}</Button></Link></div>
        </article>
      </main>
      <SiteFooter lang={lang} />
    </div>
  );
}
