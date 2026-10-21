import Link from "next/link";
import {
  ArrowRight,
  BadgeCheck,
  BarChart3,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  Code2,
  FileCheck2,
  GitBranch,
  Layers3,
  LockKeyhole,
  Mail,
  ScanSearch,
  Send,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { Reveal } from "@/components/reveal";
import { SectionTitle } from "@/components/section-title";
import { DemoWindowLazy } from "@/components/marketing/demo/demo-window-lazy";
import { RoiCalculator } from "@/components/marketing/roi-calculator";
import { Badge, Button, Card } from "@/components/ui";
import { HOME_COPY } from "@/content/home";
import { getLang } from "@/i18n";
import { cn } from "@/lib/utils";

const FEATURE_ICONS = [ScanSearch, GitBranch, BadgeCheck, Send, BarChart3, FileCheck2];
const SECURITY_ICONS = [LockKeyhole, Layers3, ShieldCheck, CircleDollarSign];
const AVATAR_STYLES = [
  "bg-primary/15 text-primary",
  "bg-info/15 text-info",
  "bg-success/15 text-success",
  "bg-warning/15 text-warning",
  "bg-destructive/15 text-destructive",
  "bg-accent text-accent-foreground",
];

export default async function Home() {
  const lang = await getLang();
  const copy = HOME_COPY[lang];

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: copy.faq.items.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };

  return (
    <div className="min-h-screen overflow-x-clip bg-background">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }} />
      <SiteNav lang={lang} />

      <main id="main-content">
        <section className="relative overflow-hidden pb-16 pt-28 md:pb-24 md:pt-36 lg:min-h-[820px] lg:pt-40">
          <div aria-hidden className="absolute inset-x-0 top-0 -z-10 h-[720px] bg-[radial-gradient(ellipse_65%_55%_at_50%_0%,hsl(var(--primary)/0.16),transparent_72%)] dark:bg-[radial-gradient(ellipse_65%_55%_at_50%_0%,hsl(var(--primary)/0.12),transparent_72%)]" />
          <div aria-hidden className="hero-grid mask-fade-top absolute inset-x-0 top-0 -z-10 h-[720px] opacity-60" />
          <div className="mx-auto grid w-full max-w-[1400px] items-center gap-14 px-5 md:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-10">
            <div>
              <Reveal>
                <Badge variant="softPrimary" className="gap-2 px-3 py-1.5 text-[11px] font-semibold">
                  <span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-60" /><span className="relative inline-flex size-2 rounded-full bg-primary" /></span>
                  {copy.hero.badge}
                </Badge>
              </Reveal>
              <Reveal delay={70}>
                <h1 className="mt-6 text-balance text-[2.75rem] font-bold leading-[1.07] tracking-[-0.04em] text-foreground sm:text-5xl xl:text-[4rem]">
                  {copy.hero.titleA} <span className="text-primary">{copy.hero.titleB}</span>
                </h1>
              </Reveal>
              <Reveal delay={140}>
                <p className="mt-6 max-w-xl text-pretty text-base leading-7 text-muted-foreground md:text-lg md:leading-8">{copy.hero.sub}</p>
              </Reveal>
              <Reveal delay={210}>
                <div className="mt-8 flex flex-wrap gap-3">
                  <Link href="/audit"><Button variant="hero" size="xl">{copy.hero.primary}<ArrowRight /></Button></Link>
                  <Link href="#demo"><Button variant="heroOutline" size="xl">{copy.hero.secondary}<ChevronRight /></Button></Link>
                </div>
                <p className="mt-4 text-xs leading-5 text-muted-foreground">{copy.hero.proof}</p>
              </Reveal>
            </div>
            <Reveal direction="left" delay={180} className="relative">
              <div aria-hidden className="absolute -inset-7 -z-10 rounded-full bg-gradient-to-br from-primary/25 via-info/10 to-transparent blur-3xl" />
              <HeroRecoveryPreview lang={lang} note={copy.hero.note} />
            </Reveal>
          </div>
        </section>

        <section className="border-y border-border/70 bg-muted/40 py-8">
          <div className="mx-auto flex w-full max-w-[1400px] flex-col items-center gap-5 px-5 md:px-8 xl:flex-row xl:justify-between">
            <p className="text-center text-xs font-semibold text-muted-foreground xl:text-left">{copy.trust.label}</p>
            <div className="flex flex-wrap items-center justify-center gap-x-7 gap-y-3">
              {copy.trust.items.map((item, index) => (
                <div key={item} className="flex items-center gap-2 text-sm font-bold tracking-tight text-muted-foreground opacity-65 transition-opacity hover:opacity-100">
                  <span className={cn("flex size-6 items-center justify-center rounded-md border border-border bg-card [&_svg]:size-3.5", index === 0 && "text-info")}>
                    {index === 0 ? <Zap /> : index === 1 ? <Mail /> : index === 2 ? <Send /> : index === 3 ? <CircleDollarSign /> : <Layers3 />}
                  </span>
                  {item}
                  {index >= 3 && <span className="rounded-full bg-muted px-1.5 py-0.5 text-[8px] font-bold uppercase text-muted-foreground">{copy.trust.roadmap}</span>}
                </div>
              ))}
            </div>
            <Link href="/integrations" className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">{copy.trust.link}<ArrowRight className="size-3" /></Link>
          </div>
        </section>

        <section id="features" className="section-y scroll-mt-20">
          <div className="mx-auto w-full max-w-[1400px] px-5 md:px-8">
            <Reveal><SectionTitle eyebrow={copy.features.eyebrow} title={copy.features.title} description={copy.features.description} /></Reveal>
            <Reveal delay={80}>
              <div className="mx-auto mt-10 grid max-w-4xl grid-cols-2 gap-px overflow-hidden rounded-2xl border border-border bg-border md:grid-cols-4">
                {copy.features.metrics.map((metric) => (
                  <div key={metric.label} className="bg-card px-5 py-5 text-center">
                    <p className="text-xl font-bold tracking-tight text-foreground md:text-2xl">{metric.value}</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">{metric.label}</p>
                  </div>
                ))}
              </div>
            </Reveal>
            <div className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {copy.features.items.map((feature, index) => {
                const Icon = FEATURE_ICONS[index];
                return (
                  <Reveal key={feature.id} delay={index * 70}>
                    <Card className="group relative h-full overflow-hidden border-border/90 p-7 transition-all duration-300 hover:-translate-y-1 hover:border-primary/30 hover:shadow-xl">
                      <div aria-hidden className="absolute -right-12 -top-12 size-32 rounded-full bg-primary/5 blur-2xl transition-colors group-hover:bg-primary/10" />
                      <div className="relative flex items-start justify-between">
                        <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary transition-transform duration-300 group-hover:scale-110"><Icon className="size-5" /></span>
                        <span className="font-mono text-[10px] text-muted-foreground/55">0{index + 1}</span>
                      </div>
                      <h3 className="relative mt-6 text-lg font-bold tracking-tight text-foreground">{feature.title}</h3>
                      <p className="relative mt-3 text-sm leading-6 text-muted-foreground">{feature.description}</p>
                      <p className="relative mt-6 border-t border-border/70 pt-4 text-[11px] font-medium text-primary">{feature.proof}</p>
                    </Card>
                  </Reveal>
                );
              })}
            </div>
          </div>
        </section>

        <section id="demo" className="section-y scroll-mt-20 border-y border-border/70 bg-muted/35">
          <div className="mx-auto w-full max-w-[1400px] px-5 md:px-8">
            <Reveal><SectionTitle eyebrow={copy.demo.eyebrow} title={copy.demo.title} description={copy.demo.description} /></Reveal>
            <Reveal delay={100} className="mt-10">
              <DemoWindowLazy lang={lang} tabLabels={copy.demo.tabs} tabNotes={copy.demo.tabNotes} />
            </Reveal>
          </div>
        </section>

        <section id="how-it-works" className="section-y scroll-mt-20">
          <div className="mx-auto w-full max-w-[1400px] px-5 md:px-8">
            <Reveal><SectionTitle eyebrow={copy.how.eyebrow} title={copy.how.title} description={copy.how.description} /></Reveal>
            <div className="relative mt-14 grid gap-5 md:grid-cols-3 md:gap-8">
              <div aria-hidden className="absolute left-[16%] right-[16%] top-8 hidden h-px bg-gradient-to-r from-border via-primary/40 to-border md:block" />
              {copy.how.steps.map((step, index) => (
                <Reveal key={step.title} delay={index * 100}>
                  <div className="relative h-full rounded-2xl border border-border bg-card p-6 md:border-0 md:bg-transparent md:p-0">
                    <span className="relative z-10 flex size-16 items-center justify-center rounded-2xl border border-primary/20 bg-background text-xl font-black text-primary shadow-lg shadow-primary/5">{index + 1}</span>
                    <p className="mt-5 text-[10px] font-bold uppercase tracking-[0.18em] text-primary">Step {index + 1}</p>
                    <h3 className="mt-2 text-xl font-bold tracking-tight">{step.title}</h3>
                    <p className="mt-3 max-w-sm text-sm leading-6 text-muted-foreground">{step.description}</p>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        <section id="security" className="scroll-mt-20 bg-[#0b1023] py-20 text-slate-100 md:py-28">
          <div className="mx-auto grid w-full max-w-[1400px] gap-12 px-5 md:px-8 lg:grid-cols-[.9fr_1.1fr] lg:items-center">
            <Reveal direction="right">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#e8734a]">{copy.security.eyebrow}</p>
              <h2 className="mt-4 text-balance text-3xl font-bold tracking-[-0.03em] text-white md:text-4xl">{copy.security.title}</h2>
              <p className="mt-5 max-w-xl text-base leading-7 text-slate-400">{copy.security.description}</p>
              <div className="mt-8 grid gap-4 sm:grid-cols-2">
                {copy.security.points.map((point, index) => {
                  const Icon = SECURITY_ICONS[index];
                  return (
                    <div key={point.title} className="rounded-xl border border-white/10 bg-white/[0.035] p-4">
                      <Icon className="size-4 text-primary" />
                      <p className="mt-3 text-sm font-semibold text-white">{point.title}</p>
                      <p className="mt-1.5 text-xs leading-5 text-slate-400">{point.description}</p>
                    </div>
                  );
                })}
              </div>
            </Reveal>
            <Reveal direction="left" delay={100}>
              <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#070b14] shadow-2xl">
                <div className="flex h-11 items-center border-b border-white/10 px-4">
                  <div className="flex gap-1.5"><span className="size-2.5 rounded-full bg-[#ff5f57]" /><span className="size-2.5 rounded-full bg-[#febc2e]" /><span className="size-2.5 rounded-full bg-[#28c840]" /></div>
                  <span className="ml-4 flex items-center gap-2 text-[11px] text-slate-400"><Code2 className="size-3.5" /> webhook.ts</span>
                  <span className="ml-auto rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-0.5 text-[9px] font-semibold text-emerald-300">verified</span>
                </div>
                <div className="p-5 md:p-7">
                  <p className="mb-5 text-xs text-slate-400">{copy.security.codeTitle}</p>
                  <pre className="overflow-x-auto font-mono text-[11px] leading-7 text-slate-300 md:text-xs">
                    {copy.security.code.map((line, index) => (
                      <div key={line} className="flex gap-4">
                        <span className="w-4 select-none text-right text-slate-600">{index + 1}</span>
                        <code className={cn(line.includes("verifyStripeSignature") && "text-amber-300", line.includes("if (seen)") && "text-sky-300", line.includes("routeToOrg") && "text-emerald-300")}>{line}</code>
                      </div>
                    ))}
                  </pre>
                  <div className="mt-5 flex items-center gap-2 rounded-xl border border-emerald-400/20 bg-emerald-400/5 px-3 py-2.5 text-[11px] text-emerald-300"><CheckCircle2 className="size-3.5" /> Signature verified · Duplicate event ignored · Routed to org_8f2</div>
                </div>
              </div>
            </Reveal>
          </div>
        </section>

        <section id="testimonials" className="section-y overflow-hidden">
          <div className="mx-auto w-full max-w-[1400px] px-5 md:px-8">
            <Reveal><SectionTitle eyebrow={copy.testimonials.eyebrow} title={copy.testimonials.title} description={copy.testimonials.description} /></Reveal>
          </div>
          <div className="marquee-paused mask-fade-both mt-12 space-y-4">
            {[0, 1].map((row) => {
              const quotes = row === 0 ? copy.testimonials.items.slice(0, 4) : copy.testimonials.items.slice(4);
              return (
                <div key={row} className={cn("flex w-max gap-4", row === 0 ? "animate-marquee-left" : "animate-marquee-right")}>
                  {[...quotes, ...quotes].map((quote, index) => (
                    <figure key={`${row}-${index}`} className="w-[330px] shrink-0 rounded-2xl border border-border bg-card p-6 shadow-sm transition-colors hover:border-primary/25 md:w-[390px]">
                      <div className="flex gap-0.5 text-primary">{Array.from({ length: 5 }).map((_, star) => <Sparkles key={star} className="size-3 fill-current" />)}</div>
                      <blockquote className="mt-4 min-h-20 text-sm leading-6 text-foreground">“{quote.quote}”</blockquote>
                      <figcaption className="mt-5 flex items-center gap-3 border-t border-border/70 pt-4">
                        <span className={cn("flex size-9 items-center justify-center rounded-full text-xs font-bold", AVATAR_STYLES[index % AVATAR_STYLES.length])}>{quote.initials}</span>
                        <span><span className="block text-xs font-semibold text-foreground">{quote.name}</span><span className="mt-0.5 block text-[11px] text-muted-foreground">{quote.role}</span></span>
                      </figcaption>
                    </figure>
                  ))}
                </div>
              );
            })}
          </div>
          <p className="mx-auto mt-6 max-w-[1400px] px-5 text-center text-[11px] text-muted-foreground md:px-8">{copy.testimonials.disclaimer}</p>
        </section>

        <section id="roi" className="section-y border-y border-border/70 bg-muted/35">
          <div className="mx-auto w-full max-w-[1200px] px-5 md:px-8">
            <Reveal><SectionTitle eyebrow={copy.roi.eyebrow} title={copy.roi.title} description={copy.roi.description} /></Reveal>
            <Reveal delay={80} className="mt-10"><RoiCalculator lang={lang} /></Reveal>
          </div>
        </section>

        <section id="faq" className="section-y">
          <div className="mx-auto grid w-full max-w-[1200px] gap-10 px-5 md:px-8 lg:grid-cols-[.8fr_1.2fr]">
            <Reveal>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-primary">{copy.faq.eyebrow}</p>
              <h2 className="mt-3 text-balance text-3xl font-bold tracking-tight md:text-4xl">{copy.faq.title}</h2>
              <p className="mt-4 text-sm leading-6 text-muted-foreground">{lang === "zh" ? "还有别的问题？可以先运行免费审计，或直接进入演示账号查看真实交互。" : "Still unsure? Run the free audit first, or open the demo account to inspect the real workflow."}</p>
              <Link href="/audit" className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">{copy.hero.primary}<ArrowRight className="size-4" /></Link>
            </Reveal>
            <div className="divide-y divide-border rounded-2xl border border-border bg-card px-5 md:px-7">
              {copy.faq.items.map((item) => (
                <details key={item.q} className="group py-5">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-left text-sm font-semibold text-foreground marker:hidden">
                    {item.q}
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground transition-transform group-open:rotate-45">+</span>
                  </summary>
                  <p className="pr-9 pt-3 text-sm leading-6 text-muted-foreground">{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="px-5 pb-20 pt-4 md:px-8 md:pb-28">
          <Reveal className="mx-auto w-full max-w-[1400px]">
            <div className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-[#e64a19] via-[#d84315] to-[#8f2d11] px-6 py-14 text-center shadow-2xl shadow-primary/20 md:px-12 md:py-20">
              <div aria-hidden className="absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(255,255,255,.24),transparent_45%)]" />
              <div aria-hidden className="hero-grid absolute inset-0 opacity-10" />
              <div className="relative mx-auto max-w-2xl">
                <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-[11px] font-semibold text-white/90"><Zap className="size-3" /> ChargeRecover</span>
                <h2 className="mt-5 text-balance text-3xl font-bold tracking-[-0.03em] text-white md:text-5xl">{copy.cta.title}</h2>
                <p className="mt-4 text-sm leading-6 text-white/75 md:text-base">{copy.cta.description}</p>
                <div className="mt-8 flex flex-wrap justify-center gap-3">
                  <Link href="/audit"><Button size="xl" className="bg-white text-[#a82b0b] shadow-lg hover:bg-white/90">{copy.cta.primary}<ArrowRight /></Button></Link>
                  <Link href="/login"><Button variant="heroOutline" size="xl" className="border-white/20 bg-white/10 text-white hover:bg-white/15">{copy.cta.secondary}</Button></Link>
                </div>
                <p className="mt-4 text-[11px] text-white/55">{copy.cta.note}</p>
              </div>
            </div>
          </Reveal>
        </section>
      </main>

      <SiteFooter lang={lang} />
    </div>
  );
}

function HeroRecoveryPreview({ lang, note }: { lang: "en" | "zh"; note: string }) {
  const rows = [
    { customer: "Acme Systems", amount: "$8,400", reason: "Insufficient funds", status: "Review" },
    { customer: "Northstar Labs", amount: "$3,200", reason: "Expired card", status: "Draft" },
    { customer: "Vertex Studio", amount: "$12,600", reason: "Hard decline", status: "Hold" },
  ];
  return (
    <div className="relative mx-auto max-w-[680px]">
      <div className="absolute -inset-4 -z-10 rounded-[2rem] bg-card/30 blur-xl" />
      <div className="overflow-hidden rounded-[1.6rem] border border-border bg-card shadow-[0_35px_90px_-32px_rgba(15,23,42,.42)]">
        <div className="flex h-11 items-center gap-2 border-b border-border bg-muted/60 px-4">
          <span className="size-2.5 rounded-full bg-destructive/70" /><span className="size-2.5 rounded-full bg-warning/70" /><span className="size-2.5 rounded-full bg-success/70" />
          <span className="ml-3 text-[11px] font-semibold">ChargeRecover</span>
          <span className="ml-auto rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-[9px] font-bold text-primary">{note}</span>
        </div>
        <div className="grid grid-cols-[140px_1fr]">
          <div className="hidden bg-sidebar p-3 text-sidebar-foreground sm:block">
            <div className="mb-4 flex items-center gap-2"><span className="flex size-7 items-center justify-center rounded-lg bg-primary text-white"><Zap className="size-3.5" /></span><span className="text-xs font-bold text-white">ChargeRecover</span></div>
            {[
              [BarChart3, lang === "zh" ? "总览" : "Overview"],
              [Layers3, lang === "zh" ? "发票" : "Invoices"],
              [BadgeCheck, lang === "zh" ? "审批" : "Approvals"],
              [Clock3, lang === "zh" ? "规则" : "Rules"],
            ].map(([Icon, label], index) => {
              const ItemIcon = Icon as typeof BarChart3;
              return <div key={String(label)} className={cn("mb-1 flex items-center gap-2 rounded-lg px-2 py-2 text-[10px]", index === 0 ? "bg-sidebar-active font-semibold text-white" : "text-sidebar-muted")}><ItemIcon className="size-3.5" />{label as string}</div>;
            })}
          </div>
          <div className="p-4 md:p-5">
            <div className="flex items-center justify-between">
              <div><p className="text-[9px] font-bold uppercase tracking-[0.16em] text-primary">RECOVERY</p><p className="mt-1 text-base font-bold">{lang === "zh" ? "待回款概览" : "Recovery overview"}</p></div>
              <span className="flex items-center gap-1 rounded-full bg-success/10 px-2 py-1 text-[9px] font-semibold text-success"><CheckCircle2 className="size-2.5" />Synced</span>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2">
              {[
                [lang === "zh" ? "待回款" : "Outstanding", "$48,250", "text-foreground"],
                [lang === "zh" ? "已逾期" : "Overdue", "$31,400", "text-destructive"],
                [lang === "zh" ? "已挽回" : "Recovered", "$12,880", "text-success"],
              ].map(([label, value, tone]) => <div key={label} className="rounded-xl border border-border bg-background/50 p-2.5"><p className="text-[8px] text-muted-foreground">{label}</p><p className={cn("mt-1 text-sm font-bold tabular-nums", tone)}>{value}</p></div>)}
            </div>
            <div className="mt-4 rounded-xl border border-border bg-background/35 p-3">
              <div className="mb-3 flex items-center justify-between"><p className="text-[10px] font-bold">{lang === "zh" ? "需要你关注" : "Needs your attention"}</p><span className="text-[9px] text-primary">{lang === "zh" ? "查看队列" : "View queue"} →</span></div>
              {rows.map((row, index) => (
                <div key={row.customer} className="grid grid-cols-[1.4fr_.7fr_1fr_auto] items-center gap-2 border-t border-border/60 py-2 text-[9px] first:border-0">
                  <span className="font-semibold">{row.customer}</span><span className="tabular-nums">{row.amount}</span><span className="text-muted-foreground">{row.reason}</span>
                  <span className={cn("rounded-full px-1.5 py-0.5 text-[8px] font-semibold", index === 2 ? "bg-destructive/10 text-destructive" : index === 1 ? "bg-info/10 text-info" : "bg-warning/10 text-warning")}>{row.status}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="absolute -bottom-5 -left-4 hidden items-center gap-2 rounded-xl border border-border bg-card px-3 py-2.5 text-[10px] font-semibold shadow-xl sm:flex"><span className="flex size-7 items-center justify-center rounded-lg bg-success/10 text-success"><CheckCircle2 className="size-3.5" /></span><span><span className="block">{lang === "zh" ? "归因已更新" : "Attribution updated"}</span><span className="block text-[8px] font-normal text-muted-foreground">Stripe auto · Your follow-up</span></span></div>
      <div className="absolute -right-3 top-20 hidden items-center gap-2 rounded-xl border border-border bg-card px-3 py-2.5 text-[10px] font-semibold shadow-xl md:flex"><span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary"><Mail className="size-3.5" /></span><span>{lang === "zh" ? "已生成草稿" : "Draft ready"}<span className="block text-[8px] font-normal text-muted-foreground">finance@acme.example</span></span></div>
    </div>
  );
}
