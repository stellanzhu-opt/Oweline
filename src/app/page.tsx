import Link from "next/link";
import { Button, Card, Badge } from "@/components/ui";
import { LanguageToggle } from "@/components/language-toggle";
import { getLang, createT } from "@/i18n";

export default async function Home() {
  const lang = await getLang();
  const t = createT(lang);
  const FEATURES: [string, string][] = [
    [t("landing.f1t"), t("landing.f1d")],
    [t("landing.f2t"), t("landing.f2d")],
    [t("landing.f3t"), t("landing.f3d")],
  ];
  return (
    <main className="mx-auto max-w-5xl px-6 py-16">
      <div className="flex items-center justify-between">
        <span className="text-lg font-bold tracking-tight">{t("brand.name")}</span>
        <div className="flex items-center gap-3">
          <LanguageToggle current={lang} />
          <Link href="/login"><Button variant="outline" size="sm">{t("common.signIn")}</Button></Link>
        </div>
      </div>
      <section className="mt-20 text-center">
        <Badge variant="info">{t("landing.badge")}</Badge>
        <h1 className="mx-auto mt-4 max-w-2xl text-4xl font-bold tracking-tight text-gray-900 sm:text-5xl">
          {t("landing.h1a")}<span className="text-indigo-600">{t("landing.h1b")}</span>
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-lg text-gray-600">{t("landing.sub")}</p>
        <div className="mt-8 flex justify-center gap-3">
          <Link href="/audit"><Button size="lg">{t("landing.ctaAudit")}</Button></Link>
          <Link href="/login"><Button size="lg" variant="outline">{t("landing.ctaDash")}</Button></Link>
        </div>
      </section>
      <section className="mt-16 grid gap-4 sm:grid-cols-3">
        {FEATURES.map(([title, desc]) => (
          <Card key={title} className="p-5">
            <h3 className="font-semibold">{title}</h3>
            <p className="mt-2 text-sm text-gray-600">{desc}</p>
          </Card>
        ))}
      </section>
      <footer className="mt-20 border-t border-gray-200 pt-6 text-center text-xs text-gray-400">
        {t("landing.footer")}
      </footer>
    </main>
  );
}
