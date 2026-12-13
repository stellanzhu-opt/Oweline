import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { BrandMark } from "@/components/brand-logo";
import { LanguageToggle } from "@/components/language-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { signOutAction } from "@/app/actions";
import { LogOut } from "lucide-react";
import { getLang } from "@/i18n";
import { requireAdmin } from "@/lib/security/authz";

export const metadata = { robots: { index: false, follow: false } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const current = await requireAdmin();
  const lang = await getLang();

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-20 border-b border-border bg-card/80 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-5 py-3 md:px-8">
          <Link href="/dashboard" className="flex items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
            <ArrowLeft className="size-4" />
            {lang === "zh" ? "返回工作区" : "Back to workspace"}
          </Link>
          <div className="mx-auto flex items-center gap-2">
            <BrandMark className="size-7" />
            <span className="text-sm font-bold">{lang === "zh" ? "数据面板" : "Analytics"}</span>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <LanguageToggle current={lang} />
            <ThemeToggle />
            <form action={signOutAction}>
              <button className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-destructive" title={lang === "zh" ? "退出登录" : "Sign out"}>
                <LogOut className="size-3.5" />
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-5 py-6 md:px-8 md:py-8">
        {children}
      </main>
      <footer className="mx-auto max-w-7xl px-5 pb-8 text-[11px] text-muted-foreground md:px-8">
        {current.user.email} · {lang === "zh" ? "仅管理员可见" : "Admin only"}
      </footer>
    </div>
  );
}
