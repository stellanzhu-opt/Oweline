import { redirect } from "next/navigation";
import { Zap, LayoutDashboard, FileText, CheckSquare, SlidersHorizontal, Settings, CreditCard, Mail, LogOut } from "lucide-react";
import Link from "next/link";
import { auth } from "@/auth";
import { signOutAction } from "@/app/actions";
import { getStripeMode } from "@/lib/stripe/provider";
import { db } from "@/db";
import { orgs, plansBilling } from "@/db/schema";
import { eq } from "drizzle-orm";
import { resolvePlanRow } from "@/lib/plans/gating";
import { trialDaysLeft } from "@/lib/plans/plan";
import { LanguageToggle } from "@/components/language-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { NavLink } from "@/components/nav-link";
import { getLang, createT, type DictKey } from "@/i18n";

const NAV: [string, DictKey, React.ReactNode][] = [
  ["/dashboard", "nav.overview", <LayoutDashboard key="i" />],
  ["/dashboard/invoices", "nav.invoices", <FileText key="i" />],
  ["/dashboard/approvals", "nav.approvals", <CheckSquare key="i" />],
  ["/dashboard/rules", "nav.rules", <SlidersHorizontal key="i" />],
  ["/dashboard/settings", "nav.settings", <Settings key="i" />],
  ["/dashboard/billing", "nav.billing", <CreditCard key="i" />],
  ["/dashboard/outbox", "nav.outbox", <Mail key="i" />],
];

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session) redirect("/login");
  const mode = getStripeMode();
  const lang = await getLang();
  const t = createT(lang);

  const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.ownerUserId, session.user!.id!)).limit(1);
  const [planRow] = org
    ? await db.select({ plan: plansBilling.plan, status: plansBilling.status, trialEndsAt: plansBilling.trialEndsAt }).from(plansBilling).where(eq(plansBilling.userId, session.user!.id!)).limit(1)
    : [undefined];
  const tier = resolvePlanRow(planRow);
  const daysLeft = trialDaysLeft(planRow?.trialEndsAt ?? null);

  return (
    <div className="flex min-h-screen bg-background">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-sidebar text-sidebar-foreground lg:flex">
        <div className="flex items-center gap-2.5 border-b border-sidebar-border px-5 py-5">
          <span className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-[#c63f1c] text-primary-foreground shadow-lg shadow-primary/20"><Zap className="size-4" /></span>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold tracking-tight text-white">{t("brand.name")}</p>
            <p className="text-[10px] text-sidebar-muted">{lang === "zh" ? "回款工作区" : "Recovery workspace"}</p>
          </div>
          <span className={`ml-auto rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
            mode === "live"
              ? "border-success/25 bg-success/10 text-success"
              : "border-sidebar-border bg-white/5 text-sidebar-muted"
          }`}>{mode}</span>
        </div>
        <nav className="flex-1 space-y-1 px-3 py-4" aria-label={t("brand.name")}>
          <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-sidebar-muted">{lang === "zh" ? "工作区" : "Workspace"}</p>
          {NAV.slice(0, 5).map(([href, key, icon]) => <NavLink key={href} href={href} icon={icon}>{t(key)}</NavLink>)}
          <p className="px-3 pb-2 pt-5 text-[10px] font-bold uppercase tracking-[0.16em] text-sidebar-muted">{lang === "zh" ? "账户" : "Account"}</p>
          {NAV.slice(5).map(([href, key, icon]) => <NavLink key={href} href={href} icon={icon}>{t(key)}</NavLink>)}
        </nav>
        <div className="border-t border-sidebar-border p-4">
          <div className="flex items-center gap-2"><LanguageToggle current={lang} variant="sidebar" className="flex-1 [&>button]:w-full [&>button]:justify-center" /><ThemeToggle variant="sidebar" label={lang === "zh" ? "切换明暗主题" : "Toggle light and dark theme"} /></div>
          <p className="mt-3 truncate text-xs text-sidebar-muted">{session.user?.email}</p>
          <form action={signOutAction} className="mt-2">
            <button className="inline-flex items-center gap-1.5 rounded-md px-1 py-1 text-xs font-medium text-sidebar-muted transition-colors hover:text-destructive">{t("common.signOut")}<LogOut className="size-3" /></button>
          </form>
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-5 py-6 md:px-8 md:py-8">
        <div className="mb-6 flex items-center justify-between gap-3 lg:hidden">
          <Link href="/dashboard" className="flex items-center gap-2 text-lg font-bold"><span className="flex size-8 items-center justify-center rounded-xl bg-primary text-primary-foreground"><Zap className="size-4" /></span>{t("brand.name")}</Link>
          <div className="flex items-center gap-2"><LanguageToggle current={lang} /><ThemeToggle /></div>
        </div>
        <div className="mb-6 flex gap-1 overflow-x-auto pb-1 lg:hidden">
          {NAV.map(([href, key, icon]) => <NavLink key={href} href={href} icon={icon}>{t(key)}</NavLink>)}
        </div>

        {tier.id === "trial" && daysLeft !== null && (
          <div className={`mb-6 rounded-xl border px-4 py-3 text-sm font-medium ${
            daysLeft <= 3 ? "border-warning/25 bg-warning/10 text-warning" : "border-primary/20 bg-primary/5 text-primary"
          }`}>{t("dash.trialBanner", { days: daysLeft })}</div>
        )}
        {tier.id === "read_only" && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm">
            <span className="text-muted-foreground">{t("dash.readonlyBanner")}</span>
            <Link href="/dashboard/billing" className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90">{t("dash.upgrade")}</Link>
          </div>
        )}
        {children}
      </main>
    </div>
  );
}

