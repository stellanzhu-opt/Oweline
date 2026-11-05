import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, Clock3, ListChecks } from "lucide-react";
import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { Badge } from "@/components/ui";
import { DocFigureFrame } from "@/components/docs/figures";
import { docs } from "@/content/library";
import { getLang } from "@/i18n";

export async function generateMetadata({ params }: { params: Promise<{ section: string; item: string }> }): Promise<Metadata> {
  const { section, item } = await params;
  const lang = await getLang();
  const group = docs[lang].find((entry) => entry.id === section);
  const article = group?.items.find((entry) => entry.slug === item);
  return article ? { title: article.title, description: article.summary, alternates: { canonical: `/docs/${section}/${item}` } } : {};
}

export function generateStaticParams() {
  return ["en", "zh"].flatMap((lang) => docs[lang as "en" | "zh"].flatMap((group) => group.items.map((item) => ({ section: group.id, item: item.slug }))));
}

export default async function DocsArticlePage({ params }: { params: Promise<{ section: string; item: string }> }) {
  const { section, item } = await params;
  const lang = await getLang();
  const groups = docs[lang];
  const group = groups.find((entry) => entry.id === section);
  const article = group?.items.find((entry) => entry.slug === item);
  if (!group || !article) notFound();
  const index = group.items.findIndex((entry) => entry.slug === article.slug);
  const prev = group.items[index - 1];
  const next = group.items[index + 1];
  const minutes = lang === "zh" ? "分钟" : "min read";
  const prereqTitle = lang === "zh" ? "开始前需要" : "Before you start";
  return (
    <div className="min-h-screen bg-background">
      <SiteNav lang={lang} />
      <main id="main-content" className="pb-20 pt-32 md:pt-40">
        <div className="mx-auto grid max-w-[1200px] gap-12 px-5 md:px-8 lg:grid-cols-[240px_minmax(0,1fr)_200px]">
          <aside className="hidden lg:block">
            <div className="sticky top-28">
              <Link href="/docs" className="block px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground hover:text-foreground">{group.title}</Link>
              <nav className="mt-3 space-y-1">
                {group.items.map((entry) => (
                  <Link key={entry.slug} href={`/docs/${group.id}/${entry.slug}`} className={"block rounded-lg px-3 py-2 text-sm " + (entry.slug === article.slug ? "bg-primary/10 font-semibold text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>{entry.title}</Link>
                ))}
              </nav>
            </div>
          </aside>
          <article className="min-w-0">
            <Link href="/docs" className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" />{lang === "zh" ? "全部文档" : "All documentation"}</Link>
            <Badge variant="softPrimary" className="mt-6">{group.title}</Badge>
            <h1 className="mt-4 text-balance text-4xl font-bold tracking-[-0.03em]">{article.title}</h1>
            <p className="mt-4 text-lg leading-8 text-muted-foreground">{article.summary}</p>
            <p className="mt-4 flex items-center gap-1.5 border-b border-border pb-6 text-xs text-muted-foreground"><Clock3 className="size-3.5" />{article.minutes} {minutes}</p>
            {article.figure ? <DocFigureFrame kind={article.figure} lang={lang} /> : null}
            {article.prerequisites && article.prerequisites.length > 0 ? (
              <div className="rounded-xl border border-border bg-muted/40 p-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground"><ListChecks className="size-3.5" />{prereqTitle}</p>
                <ul className="mt-2 space-y-1">
                  {article.prerequisites.map((line) => <li key={line} className="text-sm leading-6 text-muted-foreground">{line}</li>)}
                </ul>
              </div>
            ) : null}
            <div className="mt-8 space-y-9">
              {article.sections.map((part) => (
                <section key={part.heading}>
                  <h2 className="text-xl font-bold tracking-tight">{part.heading}</h2>
                  {part.paragraphs?.map((paragraph) => <p key={paragraph} className="mt-3 text-[15px] leading-7 text-muted-foreground">{paragraph}</p>)}
                  {part.steps && part.steps.length > 0 ? (
                    <ol className="mt-4 space-y-3">
                      {part.steps.map((step, stepIndex) => (
                        <li key={step.title} className="flex gap-3">
                          <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">{stepIndex + 1}</span>
                          <div>
                            <p className="text-sm font-semibold text-foreground">{step.title}</p>
                            <p className="mt-0.5 text-sm leading-6 text-muted-foreground">{step.detail}</p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  ) : null}
                </section>
              ))}
            </div>
            {article.faq && article.faq.length > 0 ? (
              <section className="mt-12">
                <h2 className="text-xl font-bold tracking-tight">{lang === "zh" ? "常见问题" : "FAQ"}</h2>
                <div className="mt-4 space-y-3">
                  {article.faq.map((entry) => (
                    <div key={entry.q} className="rounded-xl border border-border bg-card p-4">
                      <p className="text-sm font-semibold text-foreground">{entry.q}</p>
                      <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{entry.a}</p>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
            <div className="mt-12 grid gap-3 sm:grid-cols-2">
              {prev ? <Link href={`/docs/${group.id}/${prev.slug}`} className="flex items-center justify-between rounded-2xl border border-border bg-card p-5 transition-colors hover:border-primary/30"><ArrowLeft className="size-4 text-muted-foreground" /><span className="ml-3"><span className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{lang === "zh" ? "上一篇" : "Previous"}</span><span className="mt-0.5 block text-sm font-semibold">{prev.title}</span></span></Link> : <span />}
              {next ? <Link href={`/docs/${group.id}/${next.slug}`} className="flex items-center justify-between rounded-2xl border border-border bg-card p-5 transition-colors hover:border-primary/30"><span className="mr-3 text-right"><span className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{lang === "zh" ? "下一篇" : "Next"}</span><span className="mt-0.5 block text-sm font-semibold">{next.title}</span></span><ArrowRight className="size-4 text-primary" /></Link> : <span />}
            </div>
          </article>
          <aside className="hidden lg:block">
            <div className="sticky top-28 border-l border-border pl-5">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">{lang === "zh" ? "本页内容" : "On this page"}</p>
              <div className="mt-3 space-y-2">
                {article.sections.map((part) => <p key={part.heading} className="text-xs leading-5 text-muted-foreground">{part.heading}</p>)}
                {article.faq && article.faq.length > 0 ? <p className="text-xs leading-5 text-muted-foreground">{lang === "zh" ? "常见问题" : "FAQ"}</p> : null}
              </div>
            </div>
          </aside>
        </div>
      </main>
      <SiteFooter lang={lang} />
    </div>
  );
}