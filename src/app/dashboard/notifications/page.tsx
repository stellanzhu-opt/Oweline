import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { db, getReadyDb } from "@/db";
import { orgs, receivableAlerts } from "@/db/schema";
import { getLang } from "@/i18n";
import { requireLegalAcceptance } from "@/lib/security/authz";
import { checkOrgAccess } from "@/lib/plans/entitlements";
import { getOrgTier } from "@/lib/plans/plan";
import { readAlert, saveAlertPreferences } from "./actions";

export const dynamic = "force-dynamic";

const categories = {
  task: ["Tasks", "任务"], promise: ["Promises", "付款承诺"], aging: ["Aging", "账龄"],
  payment: ["Payment exceptions", "付款异常"], operations: ["Operational health", "运营健康"],
};

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  await getReadyDb();
  const { user } = await requireLegalAcceptance();
  const zh = await getLang() === "zh";
  const l = (en: string, cn: string) => zh ? cn : en;
  const requested = (await searchParams).category;
  const category = Object.keys(categories).find((key) => key === requested);
  const [org] = await db.select().from(orgs).where(eq(orgs.ownerUserId, user.id)).limit(1);
  if (!org) return null;
  const [alerts, access, { tier }] = await Promise.all([
    db.select().from(receivableAlerts).where(and(eq(receivableAlerts.orgId, org.id),
      category ? eq(receivableAlerts.category, category) : undefined)).orderBy(desc(receivableAlerts.createdAt)).limit(100),
    checkOrgAccess(org.id, "notify"), getOrgTier(org.id),
  ]);
  const preferences = org.receivableAlertPreferences as {
    categories?: string[]; channels?: Record<string, string[]>; agingDays?: number[];
  } | null;
  const locale = zh ? "zh-CN" : "en";
  const dateStyle = { dateStyle: "medium", timeStyle: "short" } as const;
  let dateFormat: Intl.DateTimeFormat;
  try {
    dateFormat = new Intl.DateTimeFormat(locale, { ...dateStyle, timeZone: org.timezone });
  } catch {
    dateFormat = new Intl.DateTimeFormat(locale, { ...dateStyle, timeZone: "UTC" });
  }
  return <div className="space-y-6">
    <header className="space-y-2">
      <h1 className="text-2xl font-semibold">{l("Internal notifications", "内部提醒")}</h1>
      <Link className="underline" href="/dashboard/notifications/weekly">{l("Weekly health report preview", "每周健康报告预览")}</Link>
      {access.allowed && <a className="ml-4 underline" href="#alert-preferences">{l("Alert preferences", "提醒偏好")}</a>}
    </header>
    <nav aria-label={l("Alert categories", "提醒类别")} className="flex flex-wrap gap-1 border-b pb-2">
      {[["", ["All", "全部"]], ...Object.entries(categories)].map(([key, labels]) => {
        const active = key === (category ?? "");
        return <Link key={String(key)} aria-current={active ? "page" : undefined}
          href={key ? `/dashboard/notifications?category=${key}` : "/dashboard/notifications"}
          className={`inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium ${active ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>
          {labels[zh ? 1 : 0]}
        </Link>;
      })}
    </nav>
    <section aria-label={l("Recent alerts", "最近提醒")} className="space-y-3">
      {!alerts.length && <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">{l("No alerts in this view.", "此视图暂无提醒。")}</p>}
      {alerts.map((alert) => <article key={alert.id} className="rounded-lg border p-4">
        <h2 className="font-semibold">{alert.title}</h2>
        <p className="text-sm">{alert.body}</p>
        <p className="text-sm text-muted-foreground"><time dateTime={alert.createdAt.toISOString()}>
          {dateFormat.format(alert.createdAt)}
        </time>{alert.readAt ? l(" · Read", " · 已读") : l(" · Unread", " · 未读")}
          {alert.resolvedAt ? l(" · Resolved", " · 已解决") : ""}</p>
        <div className="flex gap-4 pt-2">
          {alert.href?.startsWith("/dashboard/") && !alert.href.includes("\\") &&
            <Link className="underline" href={alert.href}>{l("Open in dashboard", "在工作台打开")}</Link>}
          {!alert.readAt && <form action={readAlert}>
            <input name="id" type="hidden" value={alert.id} />
            <button className="underline">{l("Mark as read", "标记为已读")}</button>
          </form>}
        </div>
      </article>)}
    </section>
    {access.allowed && <form id="alert-preferences" action={saveAlertPreferences} className="space-y-4 rounded-lg border bg-card p-4">
      <h2 className="text-xl font-semibold">{l("Alert preferences", "提醒偏好")}</h2>
      <p className="text-sm">{l("All enabled categories appear in the app. External delivery also requires a configured channel.", "已启用的类别会显示在应用内。外部投递还需配置对应通道。")}</p>
      {Object.entries(categories).map(([category, labels]) => <fieldset key={category} className="flex flex-wrap items-center gap-4">
        <legend className="font-medium">{labels[zh ? 1 : 0]}</legend>
        <label><input type="checkbox" name={category} defaultChecked={preferences?.categories?.includes(category) ?? true} /> {l("Enabled", "启用")}</label>
        {(tier.slackNotifications ? ["email", "telegram", "slack"] : ["email", "telegram"]).map((channel) =>
          <label key={channel}><input type="checkbox" name={`${category}:${channel}`}
            defaultChecked={preferences?.channels?.[category]?.includes(channel)} /> {channel}</label>)}
      </fieldset>)}
      <label className="block text-sm">{l("Overdue day thresholds (comma separated)", "逾期天数阈值（逗号分隔）")}
        <input name="agingDays" className="ml-2 rounded border px-2 py-1" required
          pattern={String.raw`\d{1,3}(?:\s*,\s*\d{1,3}){0,7}`} defaultValue={(preferences?.agingDays ?? [1, 8, 15, 31, 61]).join(",")} />
      </label>
      <button className="rounded border px-3 py-2">{l("Save alert preferences", "保存提醒偏好")}</button>
    </form>}
  </div>;
}
