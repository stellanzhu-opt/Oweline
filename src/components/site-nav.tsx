"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight, Menu, X } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { LanguageToggle } from "@/components/language-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui";
import { SITE_COPY } from "@/content/site";
import { cn } from "@/lib/utils";
import type { Lang } from "@/i18n";

export function SiteNav({ lang }: { lang: Lang }) {
  const copy = SITE_COPY[lang].nav;
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const home = pathname === "/";

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 18);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  useEffect(() => setOpen(false), [pathname]);

  const links = [
    { href: "/#features", label: copy.features },
    { href: "/pricing", label: copy.pricing },
    { href: "/docs", label: copy.docs },
    { href: "/playbooks", label: copy.playbooks },
    { href: "/changelog", label: copy.changelog },
    { href: "/partners", label: copy.partners },
  ];

  return (
    <>
      <header
        className={cn(
          "fixed inset-x-0 top-0 z-50 h-16 border-b transition-all duration-300 md:h-20",
          scrolled || !home
            ? "border-border/80 bg-background/85 shadow-[0_8px_30px_rgba(15,23,42,0.06)] backdrop-blur-xl"
            : "border-transparent bg-transparent"
        )}
      >
        <div className="mx-auto flex h-full w-full max-w-[1400px] items-center justify-between px-5 md:px-8">
          <BrandLogo />
          <nav className="hidden items-center gap-7 lg:flex" aria-label="Primary navigation">
            {links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                {link.label}
              </Link>
            ))}
          </nav>
          <div className="hidden items-center gap-2 md:flex">
            <LanguageToggle current={lang} />
            <ThemeToggle label={copy.theme} />
            <Link href="/login" className="ml-1 px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
              {copy.signIn}
            </Link>
            <Link href="/signup">
              <Button className="h-9 rounded-lg px-4 shadow-md shadow-primary/15">
                {copy.startFree}
                <ArrowRight className="size-3.5" />
              </Button>
            </Link>
          </div>
          <button
            type="button"
            className="inline-flex size-10 items-center justify-center rounded-xl border border-border bg-card/70 text-foreground md:hidden"
            aria-label={open ? copy.close : copy.menu}
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </header>

      {open && (
        <div className="fixed inset-0 z-40 overflow-y-auto bg-background/97 px-6 pb-8 pt-24 backdrop-blur-2xl md:hidden">
          <nav className="mx-auto flex max-w-md flex-col gap-1" aria-label="Mobile navigation">
            {links.map((link, index) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setOpen(false)}
                className="animate-fade-slide rounded-xl px-4 py-4 text-lg font-semibold text-foreground transition-colors hover:bg-muted"
                style={{ animationDelay: `${index * 45}ms` }}
              >
                {link.label}
              </Link>
            ))}
          </nav>
          <div className="mx-auto mt-8 flex max-w-md items-center gap-2 border-t border-border pt-6">
            <LanguageToggle current={lang} className="flex-1 [&>button]:w-full [&>button]:justify-center" />
            <ThemeToggle label={copy.theme} />
          </div>
          <div className="mx-auto mt-5 flex max-w-md flex-col gap-3">
            <Link href="/signup" onClick={() => setOpen(false)}>
              <Button className="h-12 w-full text-base">
                {copy.startFree}
                <ArrowRight />
              </Button>
            </Link>
            <Link href="/login" onClick={() => setOpen(false)}>
              <Button variant="outline" className="h-12 w-full text-base">{copy.signIn}</Button>
            </Link>
          </div>
        </div>
      )}
    </>
  );
}
