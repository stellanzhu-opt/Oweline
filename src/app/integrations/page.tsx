import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Code2, ShieldCheck, Webhook } from "lucide-react";
import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { Badge, Button, Card } from "@/components/ui";
import { INTERGRATIONS_COPY } from "@/content/library";
import { getLang } from "@/i18n";

export const metadata: Metadata = { title: "Integrations", description: "Connect Stripe, Resend and Telegram to Oweline. See the real status of every integration." };

export default async function IntegrationsPage() {
  const lang = await getLang();
  const copy = INTERGRATIONS_COPY[lang];
  return (
    <div className="min-h-screen bg-background">
      <SiteNav lang={lang} />
      <main id="main-content" className="pb-20 pt-32 md:pt-40">
        <section className="mx-auto max-w-[1200px] px-5 md:px-8">
          <Badge variant="softPrimary"><Webhook className="size-3" />{copy.badge}</Badge>
          <h1 className="mt-5 max-w-3xl text-balance text-4xl font-bold tracking-[-0.035em] md:text-6xl">{copy.title}</h1>
          <p className="mt-5 max-w-2xl text-base leading-7 text-muted-foreground md:text-lg">{copy.description}</p>
          <div className="mt-7 flex flex-wrap gap-3"><Link href="/dashboard/settings/connections"><Button>{copy.cta}<ArrowRight /></Button></Link><Link href="/docs"><Button variant="outline">{copy.docs}</Button></Link></div>
          <div className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {copy.cards.map((integration, index) => (
              <Card key={integration.name} className="p-6 transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md">
                <div className="flex items-start justify-between"><span className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">{index === 0 ? <Code2 className="size-5" /> : index === 2 ? <Webhook className="size-5" /> : <ShieldCheck className="size-5" />}</span><Badge variant={integration.status === "Roadmap" || integration.status === "路线图" ? "warning" : "success"}>{integration.status}</Badge></div>
                <h2 className="mt-5 text-lg font-bold">{integration.name}</h2>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{integration.description}</p>
              </Card>
            ))}
          </div>
          <div className="mt-20 grid gap-8 rounded-3xl border border-border bg-card p-6 md:p-10 lg:grid-cols-2 lg:items-center">
            <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">WEBHOOKS</p><h2 className="mt-3 text-2xl font-bold tracking-tight">{copy.securityTitle}</h2><ul className="mt-5 space-y-3">{copy.security.map((item) => <li key={item} className="flex items-start gap-2 text-sm leading-6 text-muted-foreground"><CheckCircle2 className="mt-1 size-4 shrink-0 text-success" />{item}</li>)}</ul></div>
            <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#080d17] shadow-xl"><div className="flex h-10 items-center gap-2 border-b border-white/10 px-4"><span className="size-2 rounded-full bg-red-400" /><span className="size-2 rounded-full bg-amber-400" /><span className="size-2 rounded-full bg-emerald-400" /><span className="ml-3 text-[10px] text-slate-400">{copy.codeTitle}</span></div><pre className="overflow-x-auto p-5 font-mono text-[11px] leading-6 text-slate-300">{copy.code}</pre></div>
          </div>
        </section>
      </main>
      <SiteFooter lang={lang} />
    </div>
  );
}

