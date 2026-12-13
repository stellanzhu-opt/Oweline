import { LayoutDashboard, FileText, CheckSquare, SlidersHorizontal, Settings, CreditCard, Mail, Bell, LogOut, BookOpen, BarChart3, Plug } from "lucide-react";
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
import { DashboardMenu } from "@/components/dashboard-menu";
import { getLang, createT, type DictKey } from "@/i18n";
import { requireLegalAcceptance } from "@/lib/security/authz";
import { hasActiveConnection } from "@/lib/stripe/account";
import { workbenchEnabled } from "@/lib/receivables/rollout";

export const metadata = { robots: { index: false, follow: false } };

const NAV_WORKSPACE: [string, DictKey, React.ReactNode][] = [
  ["/dashboard/invoices", "nav.invoices", <FileText key="i" />],
  ["/dashboard/approvals", "nav.approvals", <CheckSquare key="i" />],
  ["/dashboard/rules", "nav.rules", <SlidersHorizontal key="i" />],
  ["/dashboard/outbox", "nav.outbox", <Mail key="i" />],
  ["/dashboard/notifications", "nav.notifications", <Bell key="i" />],
];

const NAV_ACCOUNT: [string, DictKey, React.ReactNode][] = [
  ["/dashboard/settings/connections", "nav.connections", <Plug key="i" />],
  ["/dashboard/settings/email", "nav.emailSending", <Mail key="i" />],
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

  const [org] = await db.select({ id: orgs.id, name: orgs.name }).from(orgs).where(eq(orgs.ownerUserId, session.user!.id!)).limit(1);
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
          lastSyncAt: stripeConnections.lastSyncAt,
        })
        .from(stripeConnections)
        .where(eq(stripeConnections.orgId, org.id))
    : [];
  const hasActiveConn = hasActiveConnection(conns);
  const zh = lang === "zh";
  const statusLabel = hasActiveConn ? (zh ? "Stripe 已连接" : "Stripe connected") : (zh ? "Stripe 未连接" : "Stripe not connected");
  const lastSync = conns.reduce<Date | null>((latest, connection) =>
    connection.status === "active" && connection.stripeAccountId && connection.lastSyncAt && (!latest || connection.lastSyncAt > latest)
      ? connection.lastSyncAt : latest, null);
  const connectionStatus = (
    <div className="min-w-0">
      <Link href="/dashboard/settings/connections" className="inline-flex items-center gap-2 text-xs font-medium hover:underline">
        <span aria-hidden="true" className={`size-1.5 rounded-full ${hasActiveConn ? "bg-success" : "bg-warning"}`} />
        {statusLabel}
      </Link>
      {lastSync && <p className="mt-1 text-xs opacity-80">{zh ? "最近一次完整同步" : "Latest completed sync"} <time dateTime={lastSync.toISOString()}>
        {new Intl.DateTimeFormat(zh ? "zh-CN" : "en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(lastSync)} UTC
      </time></p>}
    </div>
  );
  const workspaceLinks = <>
    <NavLink href={showWorkbench ? "/dashboard/receivables" : "/dashboard"} icon={<LayoutDashboard />}>
      {showWorkbench ? (zh ? "应收工作台" : "Receivables") : t("nav.overview")}
    </NavLink>
    {NAV_WORKSPACE.map(([href, key, icon]) => <NavLink key={href} href={href} icon={icon}>{t(key)}</NavLink>)}
    {showWorkbench && <NavLink href="/dashboard/overview" icon={<BarChart3 />}>{t("ov.title")}</NavLink>}
  </>;
  const accountLinks = <>
    {NAV_ACCOUNT.map(([href, key, icon]) => <NavLink key={href} href={href} icon={icon}>{t(key)}</NavLink>)}
    <NavLink href="/docs" icon={<BookOpen />}>{zh ? "使用指南" : "Help & docs"}</NavLink>
    {current.user.role === "admin" && <NavLink href="/admin" icon={<BarChart3 />}>{zh ? "数据面板" : "Analytics"}</NavLink>}
  </>;

  return (
    <div className="flex min-h-screen bg-background">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-sidebar text-sidebar-foreground lg:flex">
        <div className="flex items-center gap-2.5 border-b border-sidebar-border px-5 py-5">
          <BrandMark className="size-9 shadow-lg shadow-primary/20" />
          <div className="min-w-0">
            <p className="truncate text-sm font-bold tracking-tight text-white">{t("brand.name")}</p>
            <p className="truncate text-xs text-sidebar-muted">{org?.name}</p>
          </div>
          {mode === "mock" && <span className="ml-auto rounded border border-sidebar-border px-2 py-0.5 text-xs">{zh ? "模拟模式" : "Mock mode"}</span>}
        </div>

        <div className="border-b border-sidebar-border px-5 py-3">{connectionStatus}</div>

        <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label={t("brand.name")}>
          <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-sidebar-muted">{lang === "zh" ? "工作区" : "Workspace"}</p>
          {workspaceLinks}
          <p className="px-3 pb-2 pt-5 text-[10px] font-bold uppercase tracking-[0.16em] text-sidebar-muted">{lang === "zh" ? "账户" : "Account"}</p>
          {accountLinks}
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

      <main className="min-w-0 flex-1 px-4 py-5 md:px-8 md:py-8">
        <header className="mb-6 border-b pb-4 lg:hidden">
          <div className="mb-2 flex items-center justify-between gap-2">
            <Link href="/dashboard" className="flex min-h-11 min-w-0 items-center gap-2 font-semibold">
              <BrandMark className="size-8 shrink-0" /><span className="truncate">{org?.name ?? t("brand.name")}</span>
            </Link>
            <DashboardMenu label={zh ? "菜单" : "Menu"}>
              {workspaceLinks}
              <div className="my-1 border-t border-sidebar-border" />
              {accountLinks}
              <div className="flex items-center gap-2 p-2"><LanguageToggle current={lang} variant="sidebar" /><ThemeToggle variant="sidebar" /></div>
              <form action={signOutAction}>
                <button className="flex min-h-11 items-center gap-2 px-3 text-sm">{t("common.signOut")}<LogOut className="size-4" /></button>
              </form>
            </DashboardMenu>
          </div>
          {connectionStatus}
        </header>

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
