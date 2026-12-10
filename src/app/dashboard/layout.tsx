import { LayoutDashboard, FileText, CheckSquare, SlidersHorizontal, Settings, CreditCard, Mail, Bell, LogOut, BookOpen, BarChart3, UserRound, ShieldCheck } from "lucide-react";
import { BrandMark } from "@/components/brand-logo";
import Link from "next/link";
import { signOutAction } from "@/app/actions";
import { getStripeMode } from "@/lib/stripe/provider";
import { db, getReadyDb } from "@/db";
import { orgs, plansBilling, stripeConnections } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getUserTier, trialDaysLeft } from "@/lib/plans/plan";
import { LanguageToggle } from "@/components/language-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { NavLink } from "@/components/nav-link";
import { getLang, createT, type DictKey } from "@/i18n";
import { requireLegalAcceptance } from "@/lib/security/authz";
import { hasActiveConnection } from "@/lib/stripe/account";
import { workbenchEnabled } from "@/lib/receivables/rollout";

const NAV_WORKSPACE: [string, DictKey, React.ReactNode][] = [
  ["/dashboard", "nav.overview", <LayoutDashboard key="i" />],
  ["/dashboard/invoices", "nav.invoices", <FileText key="i" />],
  ["/dashboard/approvals", "nav.approvals", <CheckSquare key="i" />],
  ["/dashboard/rules", "nav.rules", <SlidersHorizontal key="i" />],
  ["/dashboard/outbox", "nav.outbox", <Mail key="i" />],
  ["/dashboard/notifications", "nav.notifications", <Bell key="i" />],
];

const NAV_ACCOUNT: [string, DictKey, React.ReactNode][] = [
  ["/dashboard/settings/profile", "nav.profile", <UserRound key="i" />],
  ["/dashboard/settings/security", "nav.security", <ShieldCheck key="i" />],
  ["/dashboard/billing", "nav.billing", <CreditCard key="i" />],
  ["/dashboard/settings", "nav.settings", <Settings key="i" />],
];

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  await getReadyDb();
  const current = await requireLegalAcceptance();
  const session = { user: current.user };
  const mode = getStripeMode();
  const lang = await getLang();
  const t = createT(lang);

  const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.ownerUserId, session.user!.id!)).limit(1);
  const showWorkbench = org != null && workbenchEnabled(org.id);
  const [planRow] = org
    ? await db.select({ plan: plansBilling.plan, status: plansBilling.status, trialEndsAt: plansBilling.trialEndsAt }).from(plansBilling).where(eq(plansBilling.userId, session.user!.id!)).limit(1)
    : [undefined];
  const tier = await getUserTier(session.user!.id!);
  const daysLeft = trialDaysLeft(planRow?.trialEndsAt ?? null);

  // System status: Stripe connection state for the sidebar indicator.
  const conns = org
    ? await db
        .select({
          status: stripeConnections.status,
          stripeAccountId: stripeConnections.stripeAccountId,
        })
        .from(stripeConnections)
        .where(eq(stripeConnections.orgId, org.id))
    : [];
  const hasActiveConn = hasActiveConnection(conns);
  const statusLabel = lang === "zh"
    ? hasActiveConn ? "Stripe 已连接" : mode === "mock" ? "演示模式" : "Stripe 未连接"
    : hasActiveConn ? "Stripe connected" : mode === "mock" ? "Demo mode" : "Stripe not connected";

  return (
    <div className="flex min-h-screen bg-background">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-sidebar text-sidebar-foreground lg:flex">
        <div className="flex items-center gap-2.5 border-b border-sidebar-border px-5 py-5">
          <BrandMark className="size-9 shadow-lg shadow-primary/20" />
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

        {/* System status line */}
        <div className="flex items-center gap-2 border-b border-sidebar-border px-5 py-2.5">
          <span className={`size-1.5 shrink-0 rounded-full ${hasActiveConn ? "bg-success" : "bg-warning"}`} />
          <span className="text-[11px] text-sidebar-muted">{statusLabel}</span>
          <Link href="/dashboard/settings/connections" className="ml-auto text-[10px] font-medium text-sidebar-muted underline-offset-2 hover:text-sidebar-foreground hover:underline">
            {lang === "zh" ? "管理" : "Manage"}
          </Link>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label={t("brand.name")}>
          <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-sidebar-muted">{lang === "zh" ? "工作区" : "Workspace"}</p>
          {showWorkbench && <NavLink href="/dashboard/receivables" icon={<LayoutDashboard />}>{lang === "zh" ? "应收工作台" : "Receivables"}</NavLink>}
          {NAV_WORKSPACE.map(([href, key, icon]) => <NavLink key={href} href={showWorkbench && href === "/dashboard" ? "/dashboard/overview" : href} icon={icon}>{t(key)}</NavLink>)}
          <p className="px-3 pb-2 pt-5 text-[10px] font-bold uppercase tracking-[0.16em] text-sidebar-muted">{lang === "zh" ? "账户" : "Account"}</p>
          {NAV_ACCOUNT.map(([href, key, icon]) => <NavLink key={href} href={href} icon={icon}>{t(key)}</NavLink>)}
          <p className="px-3 pb-2 pt-5 text-[10px] font-bold uppercase tracking-[0.16em] text-sidebar-muted">{lang === "zh" ? "帮助" : "Help"}</p>
          <Link href="/docs" className="relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground">
            <span className="[&_svg]:size-4"><BookOpen /></span>
            {lang === "zh" ? "使用指南" : "How it works"}
          </Link>
          {current.user.role === "admin" && (
            <>
              <p className="px-3 pb-2 pt-5 text-[10px] font-bold uppercase tracking-[0.16em] text-sidebar-muted">{lang === "zh" ? "运营" : "Operations"}</p>
              <Link href="/admin" className="relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground">
                <span className="[&_svg]:size-4"><BarChart3 /></span>
                {lang === "zh" ? "数据面板" : "Analytics"}
              </Link>
            </>
          )}
        </nav>
        <div className="border-t border-sidebar-border p-4">
          <div className="flex items-center gap-2"><LanguageToggle current={lang} variant="sidebar" className="flex-1 [&>button]:w-full [&>button]:justify-center" /><ThemeToggle variant="sidebar" label={lang === "zh" ? "切换明暗主题" : "Toggle light and dark theme"} /></div>
          <p className="mt-3 truncate text-xs text-sidebar-muted">{session.user?.email}</p>
          <form action={signOutAction} className="mt-2">
            <button className="inline-flex items-center gap-1.5 rounded-md px-1 py-1 text-xs font-medium text-sidebar-muted transition-colors hover:text-destructive">{t("common.signOut")}<LogOut className="size-3" /></button>
          </form>
          <p className="mt-3 text-[11px] leading-relaxed text-sidebar-muted">
            <a href="mailto:support@oweline.com" className="font-medium text-sidebar-muted underline-offset-2 transition-colors hover:text-sidebar-foreground hover:underline">{lang === "zh" ? "联系我" : "Contact me"}</a>
            <span className="mx-1.5 text-sidebar-muted/60">·</span>
            {lang === "zh" ? "有问题或建议？欢迎邮件告诉我们" : "Questions or feedback? Drop us an email"}
          </p>
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-5 py-6 md:px-8 md:py-8">
        <div className="mb-6 flex items-center justify-between gap-3 lg:hidden">
          <Link href="/dashboard" className="flex items-center gap-2 text-lg font-bold"><BrandMark className="size-8" />{t("brand.name")}</Link>
          <div className="flex items-center gap-2"><LanguageToggle current={lang} /><ThemeToggle /></div>
        </div>
        <div className="mb-6 flex flex-col gap-2 lg:hidden">
          <div className="flex gap-1 overflow-x-auto pb-1">
            {showWorkbench && <NavLink href="/dashboard/receivables" icon={<LayoutDashboard />}>{lang === "zh" ? "应收工作台" : "Receivables"}</NavLink>}
            {NAV_WORKSPACE.map(([href, key, icon]) => <NavLink key={href} href={showWorkbench && href === "/dashboard" ? "/dashboard/overview" : href} icon={icon}>{t(key)}</NavLink>)}
          </div>
          <div className="flex gap-1 overflow-x-auto pb-1">
            {NAV_ACCOUNT.map(([href, key, icon]) => <NavLink key={href} href={href} icon={icon}>{t(key)}</NavLink>)}
            <Link href="/docs" className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              <BookOpen className="size-4" />{lang === "zh" ? "使用指南" : "How it works"}
            </Link>
            {current.user.role === "admin" && (
              <Link href="/admin" className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                <BarChart3 className="size-4" />{lang === "zh" ? "数据面板" : "Analytics"}
              </Link>
            )}
          </div>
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
