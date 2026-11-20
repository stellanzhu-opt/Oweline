import Link from "next/link";
import { cn } from "@/lib/utils";
import { getLang, createT } from "@/i18n";

/** Shared settings navigation. Server component. */
export async function SettingsTabs({ active }: { active: "general" | "email" | "connections" | "automation" | "profile" | "security" }) {
  const lang = await getLang();
  const t = createT(lang);
  const tabs = [
    { id: "profile" as const, href: "/dashboard/settings/profile", label: t("nav.profile") },
    { id: "security" as const, href: "/dashboard/settings/security", label: t("nav.security") },
    { id: "general" as const, href: "/dashboard/settings", label: t("st.tabGeneral") },
    { id: "email" as const, href: "/dashboard/settings/email", label: lang === "zh" ? "邮件与发件身份" : "Email & sending" },
    { id: "connections" as const, href: "/dashboard/settings/connections", label: t("st.tabConnections") },
    { id: "automation" as const, href: "/dashboard/settings/automation", label: t("st.tabAutomation") },
  ];
  return (
    <nav aria-label={lang === "zh" ? "设置导航" : "Settings navigation"} className="flex gap-1 overflow-x-auto border-b border-border pb-px">
      {tabs.map((tab) => (
        <Link
          key={tab.id}
          href={tab.href}
          aria-current={active === tab.id ? "page" : undefined}
          className={cn(
            "shrink-0 rounded-t-lg px-4 py-2 text-sm font-medium transition-colors",
            active === tab.id
              ? "border-b-2 border-primary text-foreground"
              : "border-b-2 border-transparent text-muted-foreground hover:text-foreground"
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
