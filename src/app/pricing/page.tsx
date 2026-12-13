import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { PricingCalculator } from "@/components/marketing/pricing-calculator";
import { Badge, Button } from "@/components/ui";
import { PRICING_COPY } from "@/content/pricing";
import { getLang } from "@/i18n";
import { publicCheckoutEnabled } from "@/lib/ops-switches";

export const metadata: Metadata = {
  title: "Pricing",
  description: "Compare Oweline plans by invoice volume and receivables workflows. Start with a 14-day Growth-level trial.",
  alternates: { canonical: "/pricing" },
};

export default async function PricingPage() {
  const lang = await getLang();
  const copy = PRICING_COPY[lang];
  const reviewMode = process.env.NODE_ENV === "production" && !publicCheckoutEnabled();
  return (
    <div className="min-h-screen bg-background">
      <SiteNav lang={lang} />
      <main id="main-content" className="pb-20 pt-32 md:pt-40">
        <section className="relative overflow-hidden px-5 md:px-8">
          <div aria-hidden className="hero-grid mask-fade-top absolute inset-x-0 top-0 -z-10 h-[520px] opacity-50" />
          <div className="mx-auto max-w-[1200px]">
            <div className="text-center">
              <Badge variant="softPrimary">{copy.badge}</Badge>
              <h1 className="mx-auto mt-5 max-w-3xl text-balance text-4xl font-bold tracking-[-0.035em] md:text-6xl">{copy.title}</h1>
              <p className="mx-auto mt-5 max-w-2xl text-pretty text-base leading-7 text-muted-foreground md:text-lg">{copy.description}</p>
            </div>
            {reviewMode && (
              <div className="mx-auto mt-6 max-w-2xl rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-sm">
                <p>{lang === "zh"
                  ? "自助订阅暂未开放。你可以先开始 14 天免费试用，无需信用卡。"
                  : "Self-serve checkout is currently closed. You can start a 14-day trial without a card."}</p>
                <a href="mailto:support@oweline.com" className="mt-2 inline-block font-medium text-primary underline">
                  {lang === "zh" ? "联系团队了解订阅" : "Contact us about subscriptions"}
                </a>
              </div>
            )}
            <PricingCalculator lang={lang} />
          </div>
        </section>
        <section className="mx-auto mt-20 max-w-[1200px] px-5 md:px-8">
          <div className="relative overflow-hidden rounded-3xl bg-[#0b1023] px-6 py-12 text-center md:px-12">
            <div aria-hidden className="animate-orb absolute left-1/2 top-0 size-72 -translate-x-1/2 rounded-full bg-primary/30 blur-3xl" />
            <h2 className="relative text-2xl font-bold text-white md:text-3xl">{PRICING_COPY[lang].bottomTitle}</h2>
            <p className="relative mx-auto mt-3 max-w-xl text-sm leading-6 text-slate-400">{PRICING_COPY[lang].bottomText}</p>
            <Link href="/audit" className="relative mt-6 inline-block"><Button size="lg">{PRICING_COPY[lang].bottomCta}<ArrowRight /></Button></Link>
          </div>
        </section>
      </main>
      <SiteFooter lang={lang} />
    </div>
  );
}
