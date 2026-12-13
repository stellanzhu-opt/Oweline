import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, CheckCircle2 } from "lucide-react";
import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { Badge } from "@/components/ui";
import { INTERGRATIONS_COPY } from "@/content/library";
import { getLang } from "@/i18n";

export const metadata: Metadata = {
  title: "Stripe and Notifications Integrations",
  description: "See Oweline's read-only Stripe connection, internal notifications and customer email channel availability.",
  alternates: { canonical: "/integrations" },
};

export default async function IntegrationsPage() {
  const lang = await getLang();
  const copy = INTERGRATIONS_COPY[lang];
  return (
    <div className="min-h-screen bg-background">
      <SiteNav lang={lang} />
      <main id="main-content" className="pb-20 pt-32 md:pt-40">
        <section className="mx-auto max-w-[1200px] px-5 md:px-8">
          <h1 className="max-w-3xl text-balance text-4xl font-bold tracking-[-0.035em] md:text-6xl">{copy.title}</h1>
          <p className="mt-5 max-w-2xl text-base leading-7 text-muted-foreground md:text-lg">{copy.description}</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/dashboard/settings/connections" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90">{copy.cta}<ArrowUpRight size={15} aria-hidden /></Link>
            <Link href="/docs" className="inline-flex min-h-11 items-center rounded-lg border border-input bg-card px-4 text-sm font-semibold hover:bg-muted">{copy.docs}</Link>
          </div>
          <div className="mt-12 divide-y divide-border border-y border-border">
            {copy.cards.map((integration) => (
              <article key={integration.name} className="grid items-start gap-2 py-4 sm:grid-cols-[12rem_minmax(0,1fr)_auto] sm:gap-4">
                <h2 className="text-base font-semibold">{integration.name}</h2>
                <p className="text-sm leading-6 text-muted-foreground">{integration.description}</p>
                <Badge className="w-fit" variant={integration.status === copy.statusLive ? "success" : "muted"}>{integration.status}</Badge>
              </article>
            ))}
          </div>
          <section className="mt-12 grid gap-5 rounded-xl border border-border bg-card p-5 sm:p-8 lg:grid-cols-2">
            <h2 className="text-2xl font-bold tracking-tight">{copy.securityTitle}</h2>
            <ul className="space-y-3">{copy.security.map((item) => <li key={item} className="flex items-start gap-2 text-sm leading-6 text-muted-foreground"><CheckCircle2 className="mt-1 size-4 shrink-0 text-success" aria-hidden />{item}</li>)}</ul>
          </section>
        </section>
      </main>
      <SiteFooter lang={lang} />
    </div>
  );
}

