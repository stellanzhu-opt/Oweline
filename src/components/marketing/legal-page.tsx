import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { Badge, Button, Card } from "@/components/ui";
import { getLang } from "@/i18n";
import { LEGAL_DOCS, type LegalKind } from "@/content/legal";

export default async function LegalPage({ kind }: { kind: LegalKind }) {
  const lang = await getLang();
  const doc = LEGAL_DOCS[kind][lang];
  const tocLabel = lang === "zh" ? "目录" : "Contents";

  return (
    <div className="min-h-screen bg-background">
      <SiteNav lang={lang} />
      <main id="main-content" className="pb-20 pt-32 md:pt-40">
        <article className="mx-auto max-w-3xl px-5 md:px-8">
          <Badge variant="outline">{doc.updated}</Badge>
          <h1 className="mt-5 text-4xl font-bold tracking-[-0.035em] md:text-5xl">{doc.title}</h1>
          <p className="mt-5 text-lg leading-8 text-muted-foreground">{doc.intro}</p>

          {doc.sections.length > 6 && (
            <nav aria-label={tocLabel} className="mt-10 rounded-xl border border-border bg-card/50 p-6">
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground">{tocLabel}</p>
              <ol className="mt-4 grid gap-x-8 gap-y-1.5 text-sm sm:grid-cols-2">
                {doc.sections.map((section, i) => (
                  <li key={section.title}>
                    <a href={`#section-${i + 1}`} className="group inline-flex gap-2 text-muted-foreground transition-colors hover:text-foreground">
                      <span className="shrink-0 font-mono text-xs leading-6 text-muted-foreground/70">{i + 1}.</span>
                      <span>{section.title}</span>
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          )}

          <div className="mt-12 space-y-10">
            {doc.sections.map((section, i) => (
              <section key={section.title} id={`section-${i + 1}`} className="scroll-mt-28">
                <h2 className="flex items-baseline gap-3 text-2xl font-bold tracking-tight">
                  <span className="shrink-0 font-mono text-base font-semibold text-muted-foreground">{i + 1}.</span>
                  <span>{section.title}</span>
                </h2>
                <ol className="mt-4 space-y-3">
                  {section.clauses.map((clause, j) => (
                    <li key={j} className="flex gap-3 text-[15px] leading-7 text-muted-foreground">
                      <span className="mt-1 shrink-0 font-mono text-xs text-muted-foreground/70">{i + 1}.{j + 1}</span>
                      <span className="max-w-prose">{clause}</span>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>

          <Card className="mt-14 border-primary/20 bg-primary/5 p-6">
            <h2 className="text-xl font-bold">{lang === "zh" ? "先测试工作流" : "Try the workflow first"}</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{lang === "zh" ? "在决定商业条款之前，可以先运行免费应收健康检查。" : "Run a free receivables health check before deciding on commercial terms."}</p>
            <Link href="/audit" className="mt-5 inline-block"><Button>{lang === "zh" ? "运行免费检查" : "Run free health check"}<ArrowRight /></Button></Link>
          </Card>
        </article>
      </main>
      <SiteFooter lang={lang} />
    </div>
  );
}