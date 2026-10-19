import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { signOutAction } from "@/app/actions";
import { getStripeMode } from "@/lib/stripe/provider";
import { Badge } from "@/components/ui";
import { LanguageToggle } from "@/components/language-toggle";
import { getLang, createT, type DictKey } from "@/i18n";

const NAV: [string, DictKey][] = [
  ["/dashboard", "nav.overview"],
  ["/dashboard/invoices", "nav.invoices"],
  ["/dashboard/approvals", "nav.approvals"],
  ["/dashboard/rules", "nav.rules"],
  ["/dashboard/settings", "nav.settings"],
  ["/dashboard/billing", "nav.billing"],
  ["/dashboard/outbox", "nav.outbox"],
];

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session) redirect("/login");
  const mode = getStripeMode();
  const lang = await getLang();
  const t = createT(lang);
  return (
    <div className="flex min-h-screen">
      <aside className="flex w-56 shrink-0 flex-col border-r border-gray-200 bg-white">
        <div className="flex items-center gap-2 p-5">
          <span className="text-base font-bold tracking-tight">{t("brand.name")}</span>
          <Badge variant={mode === "live" ? "success" : "muted"}>{mode}</Badge>
        </div>
        <nav className="flex-1 space-y-1 px-3">
          {NAV.map(([href, key]) => (
            <Link key={href} href={href} className="block rounded-md px-3 py-2 text-sm font-medium text-gray-600 hover:bg-indigo-50 hover:text-indigo-700">
              {t(key)}
            </Link>
          ))}
        </nav>
        <div className="border-t border-gray-200 p-4">
          <LanguageToggle current={lang} />
          <p className="mt-3 truncate text-xs text-gray-500">{session.user?.email}</p>
          <form action={signOutAction} className="mt-2">
            <button className="text-xs font-medium text-gray-500 hover:text-red-600">{t("common.signOut")}</button>
          </form>
        </div>
      </aside>
      <main className="flex-1 p-8">{children}</main>
    </div>
  );
}
