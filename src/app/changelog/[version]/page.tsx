import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarDays } from "lucide-react";
import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { Badge } from "@/components/ui";
import { changelog } from "@/content/library";
import { getLang } from "@/i18n";

export async function generateMetadata({ params }: { params: Promise<{ version: string }> }): Promise<Metadata> {
  const { version } = await params;
  const lang = await getLang();
  const entry = changelog[lang].find((item) => item.version === version);
  return entry ? { title: `${entry.version} — ${entry.title}`, description: entry.summary, alternates: { canonical: `/changelog/${version}` } } : {};
}

export function generateStaticParams() {
  return ["en", "zh"].flatMap((lang) => changelog[lang as "en" | "zh"].map((entry) => ({ version: entry.version })));
}

export default async function ChangelogDetailPage({ params }: { params: Promise<{ version: string }> }) {
  const { version } = await params;
  const lang = await getLang();
  const entries = changelog[lang];
  const entry = entries.find((item) => item.version === version);
  if (!entry) notFound();
  const index = entries.findIndex((item) => item.version === version);
  return (
    <div className="min-h-screen bg-background">
      <SiteNav lang={lang} />
      <main id="main-content" className="pb-20 pt-32 md:pt-40">
        <article className="mx-auto max-w-3xl px-5 md:px-8">
          <Link href="/changelog" className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" />{lang === "zh" ? "全部版本" : "All releases"}</Link>
          <div className="mt-6 flex items-center gap-3"><Badge variant="softPrimary">{entry.version}</Badge><span className="flex items-center gap-1.5 text-xs text-muted-foreground"><CalendarDays className="size-3.5" />{entry.date}</span></div>
          <h1 className="mt-4 text-balance text-4xl font-bold tracking-[-0.035em] md:text-5xl">{entry.title}</h1>
          <p className="mt-4 text-lg leading-8 text-muted-foreground">{entry.summary}</p>
          <div className="mt-9 space-y-9">{entry.sections.map((part) => <section key={part.heading}><h2 className="text-2xl font-bold tracking-tight">{part.heading}</h2>{part.paragraphs.map((paragraph) => <p key={paragraph} className="mt-4 text-[15px] leading-8 text-muted-foreground">{paragraph}</p>)}</section>)}</div>
          <div className="mt-12 flex justify-between border-t border-border pt-6">{index < entries.length - 1 ? <Link href={`/changelog/${entries[index + 1].version}`} className="text-sm font-semibold text-primary">← {entries[index + 1].version}</Link> : <span />}{index > 0 ? <Link href={`/changelog/${entries[index - 1].version}`} className="text-sm font-semibold text-primary">{entries[index - 1].version} →</Link> : null}</div>
        </article>
      </main>
      <SiteFooter lang={lang} />
    </div>
  );
}
