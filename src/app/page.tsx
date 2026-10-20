import Link from "next/link";
import { Zap, SlidersHorizontal, TrendingUp, Link2, PencilLine, BadgeCheck, ArrowRight } from "lucide-react";
import { Button, Card, Badge } from "@/components/ui";
import { LanguageToggle } from "@/components/language-toggle";
import { getLang, createT } from "@/i18n";

export default async function Home() {
  const lang = await getLang();
  const t = createT(lang);

  const FEATURES = [
    { icon: <Zap />, title: t("landing.f1t"), desc: t("landing.f1d") },
    { icon: <SlidersHorizontal />, title: t("landing.f2t"), desc: t("landing.f2d") },
    { icon: <TrendingUp />, title: t("landing.f3t"), desc: t("landing.f3d") },
  ];
  const STEPS = [
    { icon: <Link2 />, n: "01", title: t("landing.step1t"), desc: t("landing.step1d") },
    { icon: <PencilLine />, n: "02", title: t("landing.step2t"), desc: t("landing.step2d") },
    { icon: <BadgeCheck />, n: "03", title: t("landing.step3t"), desc: t("landing.step3d") },
  ];

  return (
    <div className="relative min-h-screen overflow-x-clip bg-background">
      {/* ambient indigo glow + grid texture */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-0 h-[42rem] bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,#e0e7ff,transparent_70%)]" />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-0 h-[42rem] bg-[linear-gradient(to_right,#4f46e50d_1px,transparent_1px),linear-gradient(to_bottom,#4f46e50d_1px,transparent_1px)] bg-[size:3.5rem_3.5rem] [mask-image:radial-gradient(ellipse_70%_60%_at_50%_0%,black,transparent)]" />

      {/* glassy sticky nav */}
      <header className="sticky top-0 z-20 border-b border-border/70 bg-white/70 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-6">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-indigo-700 text-white shadow-sm [&_svg]:size-4"><Zap /></span>
            <span className="text-base font-bold tracking-tight">{t("brand.name")}</span>
          </div>
          <div className="flex items-center gap-3">
            <LanguageToggle current={lang} />
            <Link href="/login"><Button variant="outline" size="sm">{t("common.signIn")}</Button></Link>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-5xl px-6">
        {/* hero */}
        <section className="pt-24 pb-16 text-center">
          <Badge variant="default" className="border-indigo-200 bg-white/80 shadow-sm">{t("landing.badge")}</Badge>
          <h1 className="mx-auto mt-5 max-w-2xl text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
            {t("landing.h1a")}
            <span className="bg-gradient-to-r from-indigo-600 to-violet-500 bg-clip-text text-transparent">{t("landing.h1b")}</span>
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-lg text-muted-foreground">{t("landing.sub")}</p>
          <div className="mt-8 flex justify-center gap-3">
            <Link href="/audit"><Button size="lg">{t("landing.ctaAudit")}<ArrowRight /></Button></Link>
            <Link href="/login"><Button size="lg" variant="outline" className="bg-white/80">{t("landing.ctaDash")}</Button></Link>
          </div>
        </section>

        {/* how it works */}
        <section className="py-10">
          <h2 className="text-center text-sm font-semibold uppercase tracking-widest text-muted-foreground">{t("landing.howTitle")}</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            {STEPS.map((s) => (
              <div key={s.n} className="relative rounded-2xl border border-border bg-card/80 p-5 backdrop-blur-sm">
                <div className="flex items-center justify-between">
                  <span className="flex size-9 items-center justify-center rounded-lg bg-secondary text-secondary-foreground [&_svg]:size-4.5">{s.icon}</span>
                  <span className="text-3xl font-black text-indigo-100">{s.n}</span>
                </div>
                <h3 className="mt-3 font-semibold text-card-foreground">{s.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{s.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* features */}
        <section className="grid gap-4 py-10 sm:grid-cols-3">
          {FEATURES.map((f) => (
            <Card key={f.title} className="p-5 transition-all hover:-translate-y-0.5 hover:shadow-md">
              <span className="flex size-9 items-center justify-center rounded-lg bg-secondary text-secondary-foreground [&_svg]:size-4.5">{f.icon}</span>
              <h3 className="mt-3 font-semibold">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.desc}</p>
            </Card>
          ))}
        </section>

        {/* CTA band */}
        <section className="py-10">
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-600 via-indigo-700 to-indigo-900 px-8 py-12 text-center shadow-lg">
            <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_50%_60%_at_50%_0%,rgba(255,255,255,0.18),transparent)]" />
            <h2 className="relative text-2xl font-bold text-white sm:text-3xl">{t("landing.ctaBandTitle")}</h2>
            <p className="relative mx-auto mt-2 max-w-md text-sm text-indigo-100">{t("landing.ctaBandSub")}</p>
            <Link href="/audit" className="relative mt-6 inline-block">
              <Button size="lg" className="bg-white text-indigo-700 hover:bg-indigo-50">{t("landing.ctaBandBtn")}<ArrowRight /></Button>
            </Link>
          </div>
        </section>
      </main>

      <footer className="relative z-10 border-t border-border py-6 text-center text-xs text-muted-foreground">
        {t("landing.footer")}
      </footer>
    </div>
  );
}
