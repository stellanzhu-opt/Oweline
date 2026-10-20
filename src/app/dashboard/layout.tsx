import { redirect } from "next/navigation";
import { Zap, LayoutDashboard, FileText, CheckSquare, SlidersHorizontal, Settings, CreditCard, Mail } from "lucide-react";
import { auth } from "@/auth";
import { signOutAction } from "@/app/actions";
import { getStripeMode } from "@/lib/stripe/provider";
import { LanguageToggle } from "@/components/language-toggle";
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
  return (
    <div className="flex min-h-screen">
      <aside className="flex w-60 shrink-0 flex-col bg-sidebar text-sidebar-foreground">
        <div className="flex items-center gap-2.5 px-5 pt-5 pb-4">
          <span className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-indigo-700 text-white shadow-md [&_svg]:size-4"><Zap /></span>
          <span className="text-base font-bold tracking-tight text-white">{t("brand.name")}</span>
          <span className={`ml-auto rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
            mode === "live"
              ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-300"
              : "border-sidebar-border bg-white/5 text-sidebar-muted"
          }`}>{mode}</span>
        </div>
        <nav className="flex-1 space-y-1 px-3">
          {NAV.map(([href, key, icon]) => (
            <NavLink key={href} href={href} icon={icon}>{t(key)}</NavLink>
          ))}
        </nav>
        <div className="border-t border-sidebar-border p-4">
          <LanguageToggle current={lang} variant="sidebar" />
          <p className="mt-3 truncate text-xs text-sidebar-muted">{session.user?.email}</p>
          <form action={signOutAction} className="mt-2">
            <button className="text-xs font-medium text-sidebar-muted transition-colors hover:text-red-400">{t("common.signOut")}</button>
          </form>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-8">{children}</main>
    </div>
  );
}
