import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, ChevronDown, LockKeyhole } from "lucide-react";
import { SiteFooter } from "@/components/site-footer";
import { SiteNav } from "@/components/site-nav";
import { HeroLink } from "@/components/marketing/hero-link";
import { HOME_COPY } from "@/content/home";
import { getLang } from "@/i18n";
import { ReceivablesDemo } from "./audit/demo/demo";

export const metadata: Metadata = { alternates: { canonical: "/" } };

const primaryLink = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring";
const secondaryLink = "inline-flex min-h-11 items-center justify-center rounded-lg border border-input bg-card px-4 py-2.5 text-sm font-semibold hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring";
const textLink = "inline-flex items-center gap-1.5 font-semibold underline decoration-border underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring";
const container = "mx-auto w-full max-w-[1280px] px-5 sm:px-8";

export default async function Home() {
  const lang = await getLang();
  const zh = lang === "zh";
  const copy = HOME_COPY[lang];
  const publicUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "") ?? "https://www.oweline.com";
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Oweline",
    url: publicUrl,
    publisher: { "@type": "Organization", name: "Oweline", url: publicUrl },
  };
  return (
    <div className="min-h-screen">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c") }} />
      <SiteNav lang={lang} />
      <main id="main-content">
        <section className={`${container} grid items-center gap-10 pb-12 pt-28 lg:grid-cols-[.88fr_1.12fr] lg:gap-12 lg:pb-20 lg:pt-40`}>
          <div>
            <p className="mb-5 text-sm font-semibold text-primary">{copy.category}</p>
            <h1 className="max-w-[18ch] text-balance text-[clamp(2.35rem,5vw,4rem)] font-bold leading-[1.07] tracking-[-.045em]">{copy.title}</h1>
            <p className="mt-5 max-w-[50ch] text-pretty text-base leading-7 text-muted-foreground sm:text-lg sm:leading-8">{copy.intro}</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <HeroLink href="/audit/demo" className={primaryLink}>{copy.demo}<ArrowUpRight size={16} aria-hidden /></HeroLink>
              <HeroLink href="/signup" className={secondaryLink}>{copy.connect}</HeroLink>
            </div>
            <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground"><LockKeyhole size={15} aria-hidden />{copy.access}</p>
          </div>
          <section id="demo" className="min-w-0 scroll-mt-24 overflow-hidden rounded-xl border border-border bg-card shadow-[0_16px_42px_-28px_rgba(15,23,42,.55)]" aria-label={zh ? "应收工作台预览" : "Receivables workbench preview"}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-sidebar px-4 py-3 text-sidebar-foreground sm:px-5">
              <h2 className="text-sm font-semibold">{zh ? "应收工作台" : "Receivables workspace"}</h2>
              <span className="rounded-md border border-sidebar-border px-2 py-1 text-xs font-medium">{zh ? "演示数据" : "Sample Data"}</span>
            </div>
            <ReceivablesDemo zh={zh} embedded />
          </section>
        </section>

        <section id="features" className="scroll-mt-20 border-y border-border bg-card py-14 sm:py-20">
          <div className={`${container} grid gap-10 lg:grid-cols-[.85fr_1.15fr] lg:gap-16`}>
            <div>
              <h2 className="max-w-[20ch] text-balance text-3xl font-bold tracking-tight sm:text-4xl">{copy.workflowTitle}</h2>
              <p className="mt-4 max-w-[48ch] text-base leading-7 text-muted-foreground">{copy.workflowIntro}</p>
              <Link href="/stripe-receivables-management" className={`${textLink} mt-6 text-sm`}>{copy.workflowLink}<ArrowUpRight size={15} aria-hidden /></Link>
            </div>
            <div className="divide-y divide-border border-y border-border">
              {copy.pillars.map(([title, description, href]) => (
                <article key={title} className="py-4">
                  <h3 className="text-lg font-semibold"><Link href={href} className={textLink}>{title}<ArrowUpRight size={15} aria-hidden /></Link></h3>
                  <p className="mt-1.5 max-w-[65ch] leading-6 text-muted-foreground">{description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="how-it-works" className={`${container} scroll-mt-20 py-14 sm:py-20`}>
          <h2 className="max-w-[24ch] text-balance text-3xl font-bold tracking-tight sm:text-4xl">{copy.stepsTitle}</h2>
          <ol className="mt-7 grid gap-5 md:grid-cols-3">
            {copy.steps.map(([title, detail], index) => (
              <li key={title} className="border-t border-border pt-4">
                <h3 className="font-semibold"><span aria-hidden="true" className="mr-2 text-primary">{index + 1}.</span>{title}</h3>
                <p className="mt-2 max-w-[40ch] leading-6 text-muted-foreground">{detail}</p>
              </li>
            ))}
          </ol>
          <div className="mt-12 grid gap-3 border-t border-border pt-6 lg:grid-cols-[.85fr_1.15fr] lg:gap-16">
            <h2 className="text-xl font-semibold">{copy.audienceTitle}</h2>
            <p className="max-w-[65ch] leading-7 text-muted-foreground">{copy.audience}</p>
          </div>
        </section>

        <section id="security" className="scroll-mt-20 bg-sidebar py-14 text-sidebar-foreground sm:py-20">
          <div className={`${container} grid gap-7 lg:grid-cols-[.85fr_1.15fr] lg:gap-16`}>
            <h2 className="max-w-[22ch] text-balance text-3xl font-bold tracking-tight sm:text-4xl">{copy.securityTitle}</h2>
            <div>
              <dl className="divide-y divide-sidebar-border border-y border-sidebar-border">
                {copy.security.map(([title, detail]) => (
                  <div key={title} className="py-4">
                    <dt className="font-semibold">{title}</dt>
                    <dd className="mt-1 max-w-[65ch] leading-6 text-sidebar-muted">{detail}</dd>
                  </div>
                ))}
              </dl>
              <div className="mt-5 flex flex-wrap gap-x-6 gap-y-3 text-sm">
                <Link href="/integrations" className={textLink}>{zh ? "集成与通道状态" : "Integrations and channel status"}</Link>
                <Link href="/privacy" className={textLink}>{zh ? "隐私与数据处理" : "Privacy and data handling"}</Link>
              </div>
            </div>
          </div>
        </section>

        <section id="faq" className={`${container} grid scroll-mt-20 gap-9 py-14 sm:py-20 lg:grid-cols-[.85fr_1.15fr] lg:gap-16`}>
          <div>
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">{copy.faqTitle}</h2>
            <Link href="/audit" className={`${textLink} mt-4 text-sm`}>{copy.audit}<ArrowUpRight size={15} aria-hidden /></Link>
          </div>
          <div className="divide-y divide-border border-y border-border">
            {copy.faq.map(([question, answer]) => (
              <details key={question} className="group py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold marker:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                  {question}<ChevronDown className="size-4 shrink-0 motion-safe:transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <p className="mt-3 max-w-[65ch] leading-7 text-muted-foreground">{answer}</p>
              </details>
            ))}
          </div>
        </section>

        <section aria-label={copy.pricing} className="border-y border-border bg-card py-8">
          <div className={`${container} flex flex-wrap items-center justify-between gap-4`}>
            <h2 className="text-xl font-semibold">{copy.pricingTitle}</h2>
            <Link href="/pricing" className={secondaryLink}>{copy.pricing}</Link>
          </div>
        </section>
        <section className={`${container} py-14 sm:py-20`}>
          <h2 className="max-w-[28ch] text-balance text-3xl font-bold tracking-tight sm:text-4xl">{copy.finish}</h2>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/signup" className={primaryLink}>{copy.signup}</Link>
            <Link href="/audit/demo" className={secondaryLink}>{copy.demo}</Link>
          </div>
        </section>
      </main>
      <SiteFooter lang={lang} />
    </div>
  );
}
