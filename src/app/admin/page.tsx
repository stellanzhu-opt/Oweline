import Link from "next/link";
import { db, getReadyDb } from "@/db";
import {
  users, orgs, plansBilling, stripeConnections, siteVisits, emailOutbox,
} from "@/db/schema";
import { and, count, desc, eq, gte, ilike, isNotNull, lte, or, sql, type SQL } from "drizzle-orm";
import { buildFunnel } from "@/lib/admin/funnel";
import { loadReceivablesCohorts } from "@/lib/admin/receivables-cohorts";
import { getUserTier, trialDaysLeft } from "@/lib/plans/plan";
import { TrendChart, CountryPie, SourceBars, type DailyPoint, type SlicePoint } from "@/components/admin/charts";
import { getLang } from "@/i18n";
import { countryNameZh } from "@/i18n/countries";
import { FilterSelect } from "@/components/admin/filter-select";
import { activeAdminPlanGrant } from "@/lib/billing/admin-grants";
import { rowsOf } from "@/lib/db-result";
import { releaseSendingSuspensionAction, resolveUnknownDeliveryAction, revokeUserPlanGrantAction, setUserPlanGrantAction } from "./actions";

const PAGE_SIZE = 20;

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string; from?: string; to?: string; source?: string; country?: string; status?: string; stripe?: string }> }) {
  const params = await searchParams;
  await getReadyDb();
  const lang = await getLang();
  const zh = lang === "zh";
  const page = Math.max(1, Number(params.page ?? "1") || 1);
  const q = (params.q ?? "").trim().slice(0, 200);
  const from = (params.from ?? "").trim();
  const to = (params.to ?? "").trim();
  const source = (params.source ?? "").trim();
  const country = (params.country ?? "").trim();
  const status = (params.status ?? "").trim();
  const stripe = (params.stripe ?? "").trim();
  const filterConditions: SQL[] = [];
  if (q) filterConditions.push(or(ilike(users.email, `%${q}%`), ilike(users.emailNormalized, `%${q}%`))!);
  if (/^\d{4}-\d{2}-\d{2}$/.test(from)) filterConditions.push(gte(users.createdAt, new Date(from + "T00:00:00.000Z")));
  if (/^\d{4}-\d{2}-\d{2}$/.test(to)) filterConditions.push(lte(users.createdAt, new Date(to + "T23:59:59.999Z")));
  if (source === "email_code" || source === "google") filterConditions.push(eq(users.signupSource, source));
  if (country) filterConditions.push(eq(users.signupCountry, country));
  if (status === "admin") filterConditions.push(eq(users.role, "admin"));
  if (status === "trial") filterConditions.push(sql`${plansBilling.plan} = 'trial'`);
  if (status === "paid") filterConditions.push(sql`${plansBilling.plan} in ('starter','growth','scale') and ${plansBilling.status} = 'active'`);
  if (status === "read_only") filterConditions.push(sql`${plansBilling.plan} = 'read_only'`);
  if (stripe === "connected") filterConditions.push(sql`exists (select 1 from orgs o join stripe_connections sc on sc.org_id = o.id where o.owner_user_id = ${users.id} and sc.status = 'active')`);
  if (stripe === "disconnected") filterConditions.push(sql`not exists (select 1 from orgs o join stripe_connections sc on sc.org_id = o.id where o.owner_user_id = ${users.id} and sc.status = 'active')`);
  const userWhere = filterConditions.length > 0 ? and(...filterConditions) : undefined;

  // --- Top cards ---
  const [visitsAgg] = await db.select({
    pageviews: count(),
    visits: sql<number>`count(distinct ${siteVisits.visitSessionId})`.mapWith(Number),
    visitors: sql<number>`count(distinct ${siteVisits.visitorId})`.mapWith(Number),
    ipVisitors: sql<number>`count(distinct ${siteVisits.ipHash})`.mapWith(Number),
  }).from(siteVisits);
  const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
  const [todayVisits] = await db.select({ c: sql<number>`count(distinct ${siteVisits.visitSessionId})`.mapWith(Number) })
    .from(siteVisits).where(gte(siteVisits.createdAt, todayStart));
  const [signupsAgg] = await db.select({ c: count() }).from(users);
  const [paidAgg] = await db.select({ c: count() }).from(plansBilling)
    .where(sql`${plansBilling.plan} in ('starter','growth','scale') and ${plansBilling.status} = 'active'`);
  const [connAgg] = await db.select({ c: sql<number>`count(distinct ${stripeConnections.orgId})`.mapWith(Number) })
    .from(stripeConnections).where(eq(stripeConnections.status, "active"));

  // --- 30-day trend ---
  const trendRows = await db.execute(sql`
    with days as (
      select generate_series((now() - interval '29 days')::date, now()::date, '1 day')::date as d
    ),
    v as (
      select created_at::date as d, count(distinct visit_session_id)::int as visits
      from site_visits where created_at >= now() - interval '30 days' group by 1
    ),
    s as (
      select created_at::date as d, count(*)::int as signups
      from users where created_at >= now() - interval '30 days' group by 1
    )
    select to_char(days.d, 'MM-DD') as date,
           coalesce(v.visits, 0) as visits,
           coalesce(s.signups, 0) as signups
    from days
    left join v on v.d = days.d
    left join s on s.d = days.d
    order by days.d
  `);
  const trend: DailyPoint[] = rowsOf<{ date: string; visits: number; signups: number }>(trendRows).map((r) => ({
    date: String(r.date), visits: Number(r.visits), signups: Number(r.signups),
  }));

  // --- Country distribution (top 8 + other) ---
  const countryRows = await db.select({
    country: sql<string>`coalesce(nullif(${siteVisits.country}, ''), 'Unknown')`,
    c: count(),
  }).from(siteVisits).groupBy(sql`1`).orderBy(sql`count(*) desc`).limit(9);
  const countryLabel = (code: string) => code === "Unknown" ? (zh ? "未知" : "Unknown") : countryNameZh(code) ?? code;
  const countryData: SlicePoint[] = countryRows.slice(0, 8).map((r) => ({
    name: countryLabel(r.country || "Unknown"), value: Number(r.c),
  }));
  if (countryRows.length > 8) {
    const rest = countryRows.slice(8).reduce((acc, r) => acc + Number(r.c), 0);
    if (rest > 0) countryData.push({ name: zh ? "其他" : "Other", value: rest });
  }

  // --- Signup sources (referral class + signup method) ---
  const refClassRows = await db.select({
    cls: sql<string>`coalesce(nullif(${siteVisits.referrerClass}, ''), 'other')`,
    c: count(),
  }).from(siteVisits).groupBy(sql`1`);
  const sourceData: SlicePoint[] = refClassRows.map((r) => ({
    name: zh
      ? ({ direct: "直接访问", search: "搜索", social: "社交", other: "其他" } as Record<string, string>)[r.cls] ?? r.cls
      : r.cls,
    value: Number(r.c),
  }));
  const methodRows = await db.select({
    src: sql<string>`coalesce(${users.signupSource}, 'email_code')`,
    c: count(),
  }).from(users).groupBy(sql`1`);
  const methodData: SlicePoint[] = methodRows.map((r) => ({
    name: zh
      ? ({ email_code: "邮箱注册", google: "Google 注册" } as Record<string, string>)[r.src] ?? r.src
      : r.src,
    value: Number(r.c),
  }));

  // --- Funnel ---
  const funnelInput = {
    totalVisitors: visitsAgg?.visitors ?? 0,
    totalSignups: Number(signupsAgg?.c ?? 0),
    stripeConnectedOrgs: connAgg?.c ?? 0,
    paidUsers: Number(paidAgg?.c ?? 0),
  };
  const funnel = buildFunnel(funnelInput);
  const cohorts = await loadReceivablesCohorts();
  const funnelLabels: Record<string, string> = zh
    ? { visit: "独立访客", signup: "注册用户", connect: "已连 Stripe", paid: "付费用户" }
    : { visit: "Visitors", signup: "Signups", connect: "Stripe connected", paid: "Paid" };

  const unknownDeliveries = await db.select({
    id: emailOutbox.id,
    orgId: emailOutbox.orgId,
    transportKind: emailOutbox.transportKind,
    toEmail: emailOutbox.toEmail,
    subject: emailOutbox.subject,
    createdAt: emailOutbox.createdAt,
  }).from(emailOutbox)
    .where(eq(emailOutbox.status, "unknown"))
    .orderBy(desc(emailOutbox.createdAt))
    .limit(20);
  const suspendedOrgs = await db.select({
    id: orgs.id,
    name: orgs.name,
    status: orgs.sendingStatus,
    reason: orgs.sendingSuspendedReason,
  }).from(orgs)
    .where(sql`${orgs.sendingStatus} in ('complaint_suspended','provider_suspended','identity_locked')`)
    .limit(20);

  // --- User detail (paged) ---
  const [totalUsers] = await db
    .select({ c: count() })
    .from(users)
    .leftJoin(plansBilling, eq(plansBilling.userId, users.id))
    .where(userWhere);
  const countryOptionRows = await db
    .selectDistinct({ country: users.signupCountry })
    .from(users)
    .where(isNotNull(users.signupCountry));
  const totalPages = Math.max(1, Math.ceil(Number(totalUsers?.c ?? 0) / PAGE_SIZE));
  const userRows = await db
    .select({
      id: users.id,
      email: users.email,
      role: users.role,
      createdAt: users.createdAt,
      source: users.signupSource,
      country: users.signupCountry,
      plan: plansBilling.plan,
      status: plansBilling.status,
      trialEndsAt: plansBilling.trialEndsAt,
      currentPeriodEnd: plansBilling.currentPeriodEnd,
      readOnly: sql<boolean>`${plansBilling.plan} = 'read_only'`,
    })
    .from(users)
    .leftJoin(plansBilling, eq(plansBilling.userId, users.id))
    .where(userWhere)
    .orderBy(sql`case when ${users.role} = 'admin' then 0 else 1 end`, desc(users.createdAt))
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE);

  const detailWithOrg = await Promise.all(userRows.map(async (u) => {
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.ownerUserId, u.id)).limit(1);
    const connCount = org
      ? (await db.select({ c: count() }).from(stripeConnections)
          .where(sql`${stripeConnections.orgId} = ${org.id} and ${stripeConnections.status} = 'active'`))[0]?.c ?? 0
      : 0;
    const tier = await getUserTier(u.id);
    const daysLeft = trialDaysLeft(u.trialEndsAt ?? null);
    const statusLabel = u.role === "admin"
      ? zh ? "管理员" : "Admin"
      : u.readOnly
        ? zh ? "只读" : "Read-only"
        : u.plan === "trial"
          ? zh ? `试用剩余 ${daysLeft ?? 0} 天` : `Trial · ${daysLeft ?? 0}d left`
          : u.currentPeriodEnd
            ? `${(u.plan ?? "").toUpperCase()} · ${u.currentPeriodEnd.toISOString().slice(0, 10)}`
            : (u.plan ?? "—");
    const grant = await activeAdminPlanGrant(u.id);
    return { ...u, connCount: Number(connCount), tierId: tier.id, statusLabel, grant };
  }));

  const L = (zhText: string, enText: string) => (zh ? zhText : enText);
  const todayDate = new Date().toISOString().slice(0, 10);
  const makeHref = (overrides: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    const keep: Record<string, string> = { q, from, to, source, country, status, stripe };
    for (const [key, value] of Object.entries(keep)) if (value) next.set(key, value);
    for (const [key, value] of Object.entries(overrides)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const query = next.toString();
    return query ? `/admin?${query}` : "/admin";
  };

  return (
    <div className="space-y-6">
      {/* Top cards */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-7">
        {[
          [L("总访问量", "Total visits"), visitsAgg?.visits ?? 0],
          [L("Pageview", "Pageviews"), visitsAgg?.pageviews ?? 0],
          [L("独立 IP 访客", "Unique IPs"), visitsAgg?.ipVisitors ?? 0],
          [L("独立访客", "Unique visitors"), visitsAgg?.visitors ?? 0],
          [L("今日访问", "Visits today"), todayVisits?.c ?? 0],
          [L("注册用户", "Signups"), Number(signupsAgg?.c ?? 0)],
          [L("付费用户", "Paid users"), Number(paidAgg?.c ?? 0)],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-xl border border-border bg-card px-4 py-3">
            <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{String(value)}</p>
          </div>
        ))}
      </div>

      {/* Trend */}
      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="mb-4 text-sm font-semibold">{L("近 30 天访问与注册", "Visits & signups · last 30 days")}</h2>
        <TrendChart data={trend} labels={{ visits: L("访问", "Visits"), signups: L("注册", "Signups") }} />
      </section>

      {/* Pie + bars */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="mb-2 text-sm font-semibold">{L("访客国家分布", "Visitor countries")}</h2>
          <p className="mb-3 text-[11px] text-muted-foreground">{L("来自 CDN 国家标头，本地开发显示未知", "From CDN country header; local shows Unknown")}</p>
          {countryData.length ? <CountryPie data={countryData} /> : <p className="py-16 text-center text-sm text-muted-foreground">{L("暂无访问数据", "No visit data yet")}</p>}
        </section>
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="mb-2 text-sm font-semibold">{L("访客来源渠道", "Traffic sources")}</h2>
          {sourceData.length ? <SourceBars data={sourceData} /> : <p className="py-16 text-center text-sm text-muted-foreground">{L("暂无访问数据", "No visit data yet")}</p>}
          <h3 className="mb-2 mt-5 text-sm font-semibold">{L("注册方式", "Signup methods")}</h3>
          {methodData.length ? <SourceBars data={methodData} color="hsl(215 90% 52%)" /> : null}
        </section>
      </div>

      {/* Funnel */}
      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="mb-4 text-sm font-semibold">{L("转化漏斗", "Conversion funnel")}</h2>
        <div className="grid gap-3 md:grid-cols-4">
          {funnel.stages.map((s) => (
            <div key={s.id} className="rounded-lg border border-border bg-background px-4 py-3">
              <p className="text-[11px] text-muted-foreground">{funnelLabels[s.id]}</p>
              <p className="mt-1 text-xl font-bold tabular-nums">{s.value.toLocaleString()}</p>
              {s.rate !== null && (
                <p className="mt-0.5 text-xs font-medium text-primary">
                  {s.id === "signup" ? L("占访客", "of visitors") : L("上一级转化", "of previous")} {s.rate}%
                </p>
              )}
            </div>
          ))}
        </div>
        <p className="mt-3 text-[11px] text-muted-foreground">
          {L("另附：注册 / 独立访客 = ", "Also: signups / visitors = ")}
          {funnel.signupRateOfVisitors !== null ? `${funnel.signupRateOfVisitors}%` : "—"}
        </p>
      </section>

      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="mb-2 text-sm font-semibold">{L("应收工作流队列 · 按 UTC 月", "Receivables cohorts · UTC month")}</h2>
        <p className="mb-3 text-xs text-muted-foreground">{L(
          "统计已记录的实际事件。首次行动包含审批、承诺、争议或外部付款报告。付费后第 30 天结束才纳入留存分母。",
          "Uses observed events. First actions include an approval, promise, dispute or external payment report. A paid account enters the D30 denominator after day 30 closes.",
        )}</p>
        {cohorts.length === 0 ? <p className="text-sm">{L("等待真实样本", "Awaiting observed activity")}</p> : <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr>{[L("月份", "Month"), L("首次行动 / 注册", "First actions / signups"),
              L("转付费 / 试用", "Conversions / trials"), L("首次付费", "First paid"),
              L("D30 活跃 / 已满观察期", "D30 active / mature"), L("已解决账款", "Resolved receivables")].map((label) =>
              <th key={label} scope="col" className="p-2">{label}</th>)}</tr></thead>
            <tbody>{cohorts.map((row) => <tr key={row.month} className="border-t border-border">
              <th scope="row" className="p-2">{row.month}</th>
              <td className="p-2">{row.signups ? `${row.firstActions} / ${row.signups}` : "—"}</td>
              <td className="p-2">{row.trials ? `${row.trialsConverted} / ${row.trials}` : "—"}</td>
              <td className="p-2">{row.paidStarts}</td>
              <td className="p-2">{row.d30Eligible ? `${row.d30Active} / ${row.d30Eligible}` : L("待观察", "Pending")}</td>
              <td className="p-2">{row.resolvedCases}</td>
            </tr>)}</tbody>
          </table>
        </div>}
      </section>

      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="mb-2 text-sm font-semibold">{L("邮件投递异常", "Mail delivery exceptions")}</h2>
        <p className="mb-4 text-[11px] text-muted-foreground">
          {L(
            "unknown 表示请求可能已被供应商接受，也可能未发出。必须先核对供应商记录，不能直接跨通道重发。",
            "Unknown means the provider may or may not have accepted the request. Verify the provider record before any retry; never replay across transports.",
          )}
        </p>
        <div className="space-y-3">
          {unknownDeliveries.map((delivery) => (
            <form key={delivery.id} action={resolveUnknownDeliveryAction} className="grid gap-2 rounded-lg border border-warning/25 bg-warning/5 p-3 md:grid-cols-[1fr_1fr_auto_auto]">
              <input type="hidden" name="outboxId" value={delivery.id} />
              <div className="min-w-0 text-xs">
                <p className="break-all font-medium">{delivery.toEmail}</p>
                <p className="break-all text-muted-foreground">{delivery.subject}</p>
              </div>
              <div className="text-xs text-muted-foreground">
                <p>{delivery.transportKind.replaceAll("_", " ")}</p>
                <p>{delivery.createdAt.toISOString()}</p>
              </div>
              <input name="reason" required placeholder={L("核对依据", "Evidence")} className="rounded-md border border-input bg-background px-2 py-1 text-xs" />
              <div className="flex gap-2">
                <button name="resolution" value="accepted" className="rounded-md border border-border px-2 py-1 text-xs">{L("已接受", "Accepted")}</button>
                <button name="resolution" value="failed" className="rounded-md border border-border px-2 py-1 text-xs">{L("可重试", "Retryable")}</button>
              </div>
            </form>
          ))}
          {unknownDeliveries.length === 0 && <p className="text-xs text-muted-foreground">{L("没有待处理的 unknown 投递。", "No unknown deliveries pending review.")}</p>}
        </div>

        <h3 className="mb-2 mt-6 text-sm font-semibold">{L("平台级发送暂停", "Platform sending suspensions")}</h3>
        <div className="space-y-2">
          {suspendedOrgs.map((org) => (
            <form key={org.id} action={releaseSendingSuspensionAction} className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/25 bg-destructive/5 p-3 text-xs">
              <input type="hidden" name="orgId" value={org.id} />
              <span className="font-medium">{org.name}</span>
              <span className="text-destructive">{org.status} · {org.reason ?? "—"}</span>
              <input name="reason" required placeholder={L("复核依据", "Review evidence")} className="min-w-48 flex-1 rounded-md border border-input bg-background px-2 py-1" />
              <button className="rounded-md border border-border px-2 py-1">{L("解除暂停", "Release")}</button>
            </form>
          ))}
          {suspendedOrgs.length === 0 && <p className="text-xs text-muted-foreground">{L("没有平台级暂停。", "No platform-level suspensions.")}</p>}
        </div>
      </section>

      {/* User detail */}
      <section className="rounded-xl border border-border bg-card p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold">{L("用户明细", "Users")}</h2>
          <form method="get" className="flex flex-wrap items-center gap-2">
            <input name="q" defaultValue={q} placeholder={L("按邮箱搜索", "Search by email")} className="h-8 w-56 rounded-md border border-input bg-background px-2 text-xs" />
            <button className="h-8 rounded-md border border-border px-3 text-xs">{L("搜索", "Search")}</button>
          </form>
        </div>
        <div className="mb-3 grid gap-3 md:grid-cols-3 lg:grid-cols-6">
          <FilterSelect name="source" label={L("来源", "Source")} current={source} allLabel={zh ? "全部" : "All"} options={[{ value: "email_code", label: L("邮箱", "Email") }, { value: "google", label: "Google" }]} />
          <FilterSelect name="country" label={L("国家", "Country")} current={country} allLabel={zh ? "全部" : "All"} options={countryOptionRows.map((row) => ({ value: row.country ?? "", label: countryNameZh(row.country) ?? row.country ?? "" }))} />
          <FilterSelect name="status" label={L("状态", "Status")} current={status} allLabel={zh ? "全部" : "All"} options={[{ value: "admin", label: L("管理员", "Admin") }, { value: "trial", label: L("试用中", "Trial") }, { value: "paid", label: L("已付费", "Paid") }, { value: "read_only", label: L("只读", "Read-only") }]} />
          <FilterSelect name="stripe" label={L("Stripe", "Stripe")} current={stripe} allLabel={zh ? "全部" : "All"} options={[{ value: "connected", label: L("已连接", "Connected") }, { value: "disconnected", label: L("未连接", "Not connected") }]} />
          <form method="get" className="flex flex-col gap-1">
            <label className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{L("注册时间", "Registered")}</label>
            <div className="flex items-center gap-1">
              <input type="date" name="from" defaultValue={from} className="h-8 rounded-md border border-input bg-background px-2 text-xs" />
              <span>{L("至", "to")}</span>
              <input type="date" name="to" defaultValue={to} className="h-8 rounded-md border border-input bg-background px-2 text-xs" />
              <button className="h-8 rounded-md border border-border px-2 text-xs">{L("筛选", "Filter")}</button>
            </div>
          </form>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                <th className="pb-2 pr-3 font-medium">{L("邮箱", "Email")}</th>
                <th className="pb-2 pr-3 font-medium">{L("注册时间", "Registered")}</th>
                <th className="pb-2 pr-3 font-medium">{L("来源", "Source")}</th>
                <th className="pb-2 pr-3 font-medium">{L("国家", "Country")}</th>
                <th className="pb-2 pr-3 font-medium">{L("状态", "Status")}</th>
                <th className="pb-2 pr-3 font-medium">{L("Stripe", "Stripe")}</th>
                <th className="pb-2 font-medium">{L("套餐授权", "Plan grant")}</th>
              </tr>
            </thead>
            <tbody>
              {detailWithOrg.map((u) => (
                <tr key={u.id} className="border-b border-border/60 last:border-0">
                  <td className="py-2.5 pr-3">
                    <span className="truncate">{u.email}</span>
                    {u.role === "admin" && <span className="ml-1.5 rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">{zh ? "管理员" : "Admin"}</span>}
                  </td>
                  <td className="py-2.5 pr-3 text-xs tabular-nums text-muted-foreground">{u.createdAt.toISOString().slice(0, 10)}</td>
                  <td className="py-2.5 pr-3 text-xs">{u.source === "google" ? "Google" : u.source === "email_code" ? (zh ? "邮箱" : "Email") : "—"}</td>
                  <td className="py-2.5 pr-3 text-xs">{u.country ? countryNameZh(u.country) ?? u.country : "—"}</td>
                  <td className="py-2.5 pr-3 text-xs">{u.statusLabel}</td>
                  <td className="py-2.5 text-xs tabular-nums">{u.connCount}</td>
                  <td className="py-2.5 pl-3 text-xs">
                    {u.role === "admin" ? "—" : (
                      <div className="flex flex-col gap-1">
                        {u.grant ? <p>{u.grant.tier.toUpperCase()} {L("至", "to")} {u.grant.endsAt.toISOString().slice(0, 10)}</p> : <p className="text-muted-foreground">—</p>}
                        <details>
                          <summary className="cursor-pointer text-primary">{L("设置套餐授权", "Set plan grant")}</summary>
                          <form action={setUserPlanGrantAction} className="mt-2 flex flex-col gap-2">
                            <input type="hidden" name="userId" value={u.id} />
                            <select name="tier" defaultValue={u.grant?.tier ?? "starter"} className="h-8 rounded-md border border-input bg-background px-2 text-xs">
                              <option value="starter">Starter</option>
                              <option value="growth">Growth</option>
                            </select>
                            <input type="date" name="startsAt" defaultValue={u.grant?.startsAt.toISOString().slice(0, 10) ?? todayDate} required className="h-8 rounded-md border border-input bg-background px-2 text-xs" />
                            <input type="date" name="endsAt" defaultValue={u.grant?.endsAt.toISOString().slice(0, 10)} required className="h-8 rounded-md border border-input bg-background px-2 text-xs" />
                            <input name="reason" placeholder={L("备注（可选）", "Reason (optional)")} className="h-8 rounded-md border border-input bg-background px-2 text-xs" />
                            <button className="h-8 rounded-md border border-border px-3 text-xs">{L("保存授权", "Save grant")}</button>
                          </form>
                          {u.grant && (
                            <form action={revokeUserPlanGrantAction} className="mt-1">
                              <input type="hidden" name="userId" value={u.id} />
                              <button className="text-xs text-destructive">{L("清除授权", "Revoke grant")}</button>
                            </form>
                          )}
                        </details>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {!detailWithOrg.length && (
                <tr><td colSpan={7} className="py-8 text-center text-muted-foreground">{L("暂无用户", "No users yet")}</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {totalPages > 1 && (
          <div className="mt-4 flex items-center justify-end gap-2 text-xs">
            {page > 1 && <Link href={makeHref({ page: String(page - 1) })} className="rounded-md border border-border px-3 py-1.5 hover:bg-muted">{L("上一页", "Prev")}</Link>}
            <span className="text-muted-foreground">{page} / {totalPages}</span>
            {page < totalPages && <Link href={makeHref({ page: String(page + 1) })} className="rounded-md border border-border px-3 py-1.5 hover:bg-muted">{L("下一页", "Next")}</Link>}
          </div>
        )}
      </section>
    </div>
  );
}
