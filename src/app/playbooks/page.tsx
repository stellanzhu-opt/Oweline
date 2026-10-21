import type { Metadata } from "next";
import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { PlaybookGrid } from "@/components/marketing/playbook-grid";
import { Badge } from "@/components/ui";
import { playbooks } from "@/content/library";
import { getLang } from "@/i18n";

export const metadata: Metadata = { title: "Playbooks", description: "Practical, evidence-minded playbooks for failed-payment recovery, Stripe retries, collection cadence and compliance." };

export default async function PlaybooksPage() {
  const lang = await getLang();
  return (
    <div className="min-h-screen bg-background">
      <SiteNav lang={lang} />
      <main id="main-content" className="pb-20 pt-32 md:pt-40">
        <section className="relative px-5 md:px-8"><div aria-hidden className="hero-grid mask-fade-top absolute inset-x-0 top-0 -z-10 h-[480px] opacity-50" />
          <div className="mx-auto max-w-[1200px]">
            <Badge variant="softPrimary">{lang === "zh" ? "可执行的回款方法" : "Practical recovery playbooks"}</Badge>
            <h1 className="mt-5 max-w-3xl text-balance text-4xl font-bold tracking-[-0.035em] md:text-6xl">{lang === "zh" ? "把回款经验变成可执行剧本" : "Playbooks for getting paid"}</h1>
            <p className="mt-5 max-w-2xl text-base leading-7 text-muted-foreground md:text-lg">{lang === "zh" ? "围绕拒付分类、催收节奏、触达通道、Stripe 与合规的真实操作指南。每篇都对应产品中的具体能力。" : "Field-tested guidance on decline codes, cadence, channels, Stripe behavior and compliance. Each playbook maps to a concrete product capability."}</p>
            <PlaybookGrid items={playbooks[lang]} lang={lang} />
          </div>
        </section>
      </main>
      <SiteFooter lang={lang} />
    </div>
  );
}
