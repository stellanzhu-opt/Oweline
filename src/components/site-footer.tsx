import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { LanguageToggle } from "@/components/language-toggle";
import { SITE_COPY } from "@/content/site";
import type { Lang } from "@/i18n";

export function SiteFooter({ lang }: { lang: Lang }) {
  const copy = SITE_COPY[lang].footer;
  const columns = [
    {
      title: copy.product,
      links: [
        ["/#features", copy.features],
        ["/audit/demo", lang === "zh" ? "工作台演示" : "Workbench demo"],
        ["/pricing", copy.pricing],
        ["/audit", copy.audit],
        ["/changelog", copy.changelog],
      ],
    },
    {
      title: copy.resources,
      links: [
        ["/docs", copy.docs],
        ["/playbooks", copy.playbooks],
        ["/integrations", copy.integrations],
      ],
    },
    {
      title: copy.company,
      links: [
        ["/#how-it-works", copy.about],
        ["/#security", copy.security],
        ["/partners", copy.partners],
        ["mailto:support@oweline.com", copy.contact],
      ],
    },
    {
      title: copy.legal,
      links: [
        ["/legal", lang === "zh" ? "法律文档总览" : "Legal overview"],
        ["/privacy", copy.privacy],
        ["/terms", copy.terms],
        ["/dpa", copy.dpa],
        ["/aup", copy.aup],
        ["/refund", copy.refund],
      ],
    },
  ] as const;

  return (
    <footer className="border-t border-border bg-background">
      <div className="mx-auto w-full max-w-[1400px] px-5 py-14 md:px-8 md:py-20">
        <div className="grid grid-cols-2 gap-x-5 gap-y-8 lg:grid-cols-[1.7fr_repeat(4,1fr)]">
          <div className="col-span-2 max-w-sm lg:col-span-1">
            <BrandLogo />
            <p className="mt-4 text-sm leading-6 text-muted-foreground">{copy.tagline}</p>
            <p className="mt-3 text-xs leading-5 text-muted-foreground">
              {copy.access}
            </p>
          </div>
          {columns.map((column) => (
            <div key={column.title}>
              <p className="text-sm font-semibold text-foreground">{column.title}</p>
              <ul className="mt-4 space-y-2.5">
                {column.links.map(([href, label]) => (
                  <li key={href}>
                    <Link href={href} className="group inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground">
                      {label}
                      {href.startsWith("mailto") && <ArrowUpRight className="size-3 opacity-0 transition-opacity group-hover:opacity-100" />}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-12 flex flex-col gap-4 border-t border-border pt-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p>© 2026 Oweline. {copy.rights}</p>
            <p className="mt-2 max-w-xl leading-5 opacity-80">{copy.stripeNote}</p>
          </div>
          <div className="flex items-center gap-3">
            <span>{copy.built}</span>
            <LanguageToggle current={lang} />
          </div>
        </div>
      </div>
    </footer>
  );
}
