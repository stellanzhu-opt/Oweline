"use client";

import Link from "next/link";
import { useRef } from "react";
import { Menu, X } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { LanguageToggle } from "@/components/language-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { SITE_COPY } from "@/content/site";
import type { Lang } from "@/i18n";

export function SiteNav({ lang }: { lang: Lang }) {
  const copy = SITE_COPY[lang].nav;
  const dialog = useRef<HTMLDialogElement>(null);
  const demo = lang === "zh" ? "演示" : "Demo";
  const links = [
    { href: "/#features", label: copy.features },
    { href: "/audit/demo", label: demo },
    { href: "/pricing", label: copy.pricing },
    { href: "/docs", label: copy.docs },
  ];
  const signup = "inline-flex min-h-10 items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90";
  const close = () => dialog.current?.close();

  return (
    <header className="fixed inset-x-0 top-0 z-50 h-16 border-b border-border bg-background/95 backdrop-blur-sm md:h-[72px]">
      <div className="mx-auto flex h-full w-full max-w-[1280px] items-center justify-between gap-3 px-5 sm:px-8">
        <BrandLogo />
        <nav className="hidden items-center gap-7 lg:flex" aria-label={lang === "zh" ? "主导航" : "Primary navigation"}>
          {links.map((link) => <Link key={link.href} href={link.href} className="text-sm font-medium text-muted-foreground hover:text-foreground">{link.label}</Link>)}
        </nav>
        <div className="hidden items-center gap-3 lg:flex">
          <LanguageToggle current={lang} />
          <ThemeToggle label={copy.theme} />
          <Link href="/login" className="px-1 py-2 text-sm font-medium text-muted-foreground hover:text-foreground">{copy.signIn}</Link>
          <Link href="/signup" className={signup}>{copy.startFree}</Link>
        </div>
        <div className="flex items-center gap-2 lg:hidden">
          <Link href="/audit/demo" className="inline-flex min-h-11 items-center px-2 text-sm font-semibold">{demo}</Link>
          <button type="button" className="inline-flex size-11 items-center justify-center rounded-lg border border-border" aria-label={copy.menu}
            aria-haspopup="dialog" aria-controls="site-mobile-menu" onClick={() => dialog.current?.showModal()}>
            <Menu className="size-5" aria-hidden />
          </button>
        </div>
      </div>

      <dialog ref={dialog} id="site-mobile-menu" aria-label={copy.menu}
        className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-sm border-l border-border bg-background p-5 text-foreground backdrop:bg-black/40">
        <div className="flex items-center justify-between">
          <BrandLogo />
          <button type="button" autoFocus onClick={close} aria-label={copy.close} className="inline-flex size-11 items-center justify-center rounded-lg border border-border">
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <nav className="mt-6 divide-y divide-border border-y border-border" aria-label={lang === "zh" ? "移动导航" : "Mobile navigation"}>
          {links.map((link) => <Link key={link.href} href={link.href} onClick={close} className="flex min-h-12 items-center font-semibold">{link.label}</Link>)}
        </nav>
        <div className="mt-5 flex items-center gap-3">
          <LanguageToggle current={lang} />
          <ThemeToggle label={copy.theme} />
        </div>
        <div className="mt-5 flex flex-col gap-3">
          <Link href="/signup" onClick={close} className={signup}>{copy.startFree}</Link>
          <Link href="/login" onClick={close} className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border text-sm font-semibold">{copy.signIn}</Link>
        </div>
      </dialog>
    </header>
  );
}
