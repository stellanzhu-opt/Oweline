import type { Metadata } from "next";
import Link from "next/link";
import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { PlaybookGrid } from "@/components/marketing/playbook-grid";
import { Badge } from "@/components/ui";
import { playbooks } from "@/content/library";
import { solutionSlugs, solutions } from "@/content/solutions";
import { getLang } from "@/i18n";

export const metadata: Metadata = {
  title: "Stripe Receivables and Invoice Follow-up Playbooks",
  description: "Practical guides to Stripe invoice exceptions, failed payments, customer follow-ups and external payment reconciliation.",
  alternates: { canonical: "/playbooks" },
};

export default async function PlaybooksPage() {
  const lang = await getLang();
  return (
    <div className="min-h-screen bg-background">
      <SiteNav lang={lang} />
      <main id="main-content" className="pb-20 pt-32 md:pt-40">
        <section className="relative px-5 md:px-8"><div aria-hidden className="hero-grid mask-fade-top absolute inset-x-0 top-0 -z-10 h-[480px] opacity-50" />
          <div className="mx-auto max-w-[1200px]">
            <Badge variant="softPrimary">{lang === "zh" ? "可执行的回款方法" : "Practical recovery playbooks"}</Badge>
            <h1 className="mt-5 max-w-3xl text-balance text-4xl font-bold tracking-[-0.035em] md:text-6xl">{lang === "zh" ? "Stripe 应收账款操作指南" : "Stripe receivables playbooks"}</h1>
            <p className="mt-5 max-w-2xl text-base leading-7 text-muted-foreground md:text-lg">{lang === "zh" ? "从处理失败发票，到记录付款承诺、客户争议和外部付款。" : "Workflows for reviewing failed invoices, following up on customer commitments and verifying external payments."}</p>
            <ul className="mt-6 divide-y divide-border border-y border-border">
              {solutionSlugs.map((slug) => (
                <li key={slug}>
                  <Link href={`/${slug}`} className="block py-3 text-sm font-medium text-primary hover:underline">
                    {solutions[slug][lang].title}
                  </Link>
                </li>
              ))}
            </ul>
            <PlaybookGrid items={playbooks[lang]} lang={lang} />
          </div>
        </section>
      </main>
      <SiteFooter lang={lang} />
    </div>
  );
}
