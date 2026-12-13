import Link from "next/link";
import type { Metadata } from "next";
import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { getLang } from "@/i18n";
import { solutionSlugs, solutions, type SolutionSlug } from "@/content/solutions";

export function solutionMetadata(slug: SolutionSlug): Metadata {
  const { title, summary } = solutions[slug].en;
  return { title, description: summary, alternates: { canonical: `/${slug}` } };
}

export async function SolutionPage({ slug }: { slug: SolutionSlug }) {
  const lang = await getLang();
  const zh = lang === "zh";
  const solution = solutions[slug][lang];
  return (
    <>
      <SiteNav lang={lang} />
      <main id="main-content" className="mx-auto max-w-6xl px-5 pb-20 pt-28 sm:px-8 md:pt-36">
        <header className="max-w-4xl border-b border-border pb-9">
          <Link href="/playbooks" className="text-sm font-medium text-primary hover:underline">
            {zh ? "应收工作流指南" : "Receivables playbooks"}
          </Link>
          <h1 className="mt-4 text-balance text-4xl font-semibold tracking-tight md:text-6xl">{solution.heading}</h1>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted-foreground">{solution.summary}</p>
          <Link href="/audit/demo" className="mt-6 inline-flex min-h-11 items-center rounded-md bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
            {zh ? "查看示例工作台" : "Explore the sample workbench"}
          </Link>
        </header>
        <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <ol className="divide-y divide-border border-b border-border">
            {solution.steps.map(([title, description], index) => (
              <li key={title} className="grid grid-cols-[auto_1fr] gap-4 py-6 first:pt-0">
                <span aria-hidden className="text-sm font-semibold tabular-nums text-primary">{index + 1}</span>
                <div>
                  <h2 className="text-xl font-semibold">{title}</h2>
                  <p className="mt-2 leading-relaxed text-muted-foreground">{description}</p>
                </div>
              </li>
            ))}
          </ol>
          <aside className="self-start rounded-lg border border-border bg-card p-6">
            <h2 className="font-semibold">{zh ? "示例场景" : "Sample scenario"}</h2>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{solution.sample}</p>
            <nav aria-label={zh ? "相关工作流" : "Related workflows"} className="mt-6 space-y-3 border-t border-border pt-5">
              {solutionSlugs.filter((item) => item !== slug).map((item) => (
                <Link key={item} href={`/${item}`} className="block text-sm font-medium text-primary hover:underline">
                  {solutions[item][lang].title}
                </Link>
              ))}
            </nav>
          </aside>
        </div>
        <section className="mt-10 max-w-2xl">
          <h2 className="text-xl font-semibold">{solution.question}</h2>
          <p className="mt-3 leading-relaxed text-muted-foreground">{solution.answer}</p>
        </section>
      </main>
      <SiteFooter lang={lang} />
    </>
  );
}
