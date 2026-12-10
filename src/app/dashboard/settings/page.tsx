import { getReadyDb, db } from "@/db";
import { orgs, notificationChannels } from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { saveOrgAction, saveNotificationAction, deleteNotificationAction, setRecoveryDigestAction, sendWeeklyDigestAction } from "@/app/actions";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, Button, Input, Label } from "@/components/ui";
import { getLang, createT } from "@/i18n";
import { getCurrentUser } from "@/lib/security/authz";
import { ERROR_KEYS } from "./error-keys";
import { SettingsTabs } from "./settings-tabs";
import { getOrgTier } from "@/lib/plans/plan";
import { UpgradeGate } from "@/components/upgrade-gate";

export const dynamic = "force-dynamic";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ error?: string; digest?: string }> }) {
  await getReadyDb();
  const sp = await searchParams;
  const lang = await getLang();
  const t = createT(lang);
  const errorKey = sp.error ? ERROR_KEYS[sp.error] : undefined;
  const current = await getCurrentUser();
  const [org] = current
    ? await db.select().from(orgs).where(eq(orgs.ownerUserId, current.user.id)).limit(1)
    : [];
  const channels = org
    ? await db.select().from(notificationChannels).where(eq(notificationChannels.orgId, org.id)).orderBy(desc(notificationChannels.createdAt))
    : [];
  const tier = org ? (await getOrgTier(org.id)).tier : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("st.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("st.subGeneral")}</p>
      </div>
      <SettingsTabs active="general" />
      <div className="flex gap-4">
        <Link className="underline" href="/dashboard/notifications">{lang === "zh" ? "内部提醒与偏好" : "Internal notifications and preferences"}</Link>
        <Link className="underline" href="/dashboard/notifications/weekly">{lang === "zh" ? "每周健康报告预览" : "Weekly health report preview"}</Link>
      </div>

      {errorKey && (
        <div className="rounded-lg border border-warning/25 bg-warning/10 p-4 text-sm text-warning">
          {t(errorKey)}
        </div>
      )}

      {org && org.sendingStatus !== "active" && (
        <div className="rounded-lg border border-destructive/25 bg-destructive/10 p-4 text-sm text-destructive">
          {lang === "zh"
            ? "当前发件身份未激活或已被暂停。完成邮箱验证后可恢复；若因投诉被暂停，请联系支持。"
            : "Outbound sending is locked or suspended. Verify the owner email to unlock it, or contact support if it was suspended for complaints."}
          {org.sendingSuspendedReason ? ` (${org.sendingSuspendedReason})` : ""}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("st.orgTitle")}</CardTitle>
          <CardDescription>{t("st.orgDesc")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form action={saveOrgAction} className="grid max-w-xl gap-4">
            <div>
              <Label>{t("st.brandName")}</Label>
              <Input name="brandName" defaultValue={org?.brandName ?? ""} className="mt-1" />
            </div>
            <div>
              <Button type="submit">{t("st.saveOrg")}</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{lang === "zh" ? "账号安全" : "Account security"}</CardTitle>
          <CardDescription>{lang === "zh" ? "修改密码、启用 TOTP 两步验证或撤销全部会话。" : "Change your password, enable TOTP two-step verification or revoke all sessions."}</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/dashboard/settings/security"><Button type="button" variant="outline">{lang === "zh" ? "打开安全设置" : "Open security settings"}</Button></Link>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("st.digestTitle")}</CardTitle>
          <CardDescription>{t("st.digestDesc")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {sp.digest === "sent" && (
            <p className="rounded-lg border border-success/25 bg-success/10 px-3 py-2 text-xs text-success">{t("st.digestSent")}</p>
          )}
          {sp.digest === "failed" && (
            <p className="rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-xs text-warning">{t("st.digestFailed")}</p>
          )}
          <form action={setRecoveryDigestAction} className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="enabled"
                defaultChecked={org?.recoveryDigestEnabled ?? true}
                className="h-4 w-4 rounded border-input"
              />
              {t("st.digestEnabled")}
            </label>
            <Button type="submit" variant="outline" size="sm">{t("common.save")}</Button>
          </form>
          <form action={sendWeeklyDigestAction}>
            <Button type="submit" variant="outline" size="sm">{t("st.digestSendNow")}</Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("st.notifTitle")}</CardTitle>
          <CardDescription>{t("st.notifDesc")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form action={saveNotificationAction} className="flex max-w-xl flex-wrap items-end gap-3">
            <div>
              <Label>{t("st.notifChannel")}</Label>
              <select name="channel" className="mt-1 block rounded-md border border-input bg-card px-3 py-2 text-sm">
                <option value="email">{t("st.notifEmail")}</option>
                <option value="telegram">{t("st.notifTelegram")}</option>
                <option value="slack">{t("st.notifSlack")} {tier?.slackNotifications ? "" : "· Growth"}</option>
              </select>
            </div>
            <div className="flex-1">
              <Label>{t("st.notifTarget")}</Label>
              <Input name="target" placeholder={t("st.notifPlaceholder")} className="mt-1" />
            </div>
            <Button type="submit">{t("st.notifAdd")}</Button>
          </form>
          {!tier?.slackNotifications && (
            <UpgradeGate
              lang={lang}
              currentPlan={tier?.label ?? "Read-only"}
              requiredPlan="Growth"
              featureName={lang === "zh" ? "Slack 通知" : "Slack notifications"}
              description={lang === "zh"
                ? "把审批提醒、回款和高风险失败发送到 Slack 财务频道。邮件与 Telegram 不受此限制。"
                : "Route approval nudges, recoveries and high-risk failures into a Slack finance channel. Email and Telegram remain available on your current plan."}
              highlights={lang === "zh"
                ? ["审批摘要", "回款提醒", "高风险失败通知"]
                : ["Approval digest", "Recovery alerts", "High-risk failure alerts"]}
              compact
              className="mt-4 max-w-xl"
            />
          )}
          {channels.length > 0 && (
            <div className="mt-5 space-y-2">
              {channels.map((channel) => (
                <div key={channel.id} className="flex max-w-xl items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
                  <div className="min-w-0">
                    <span className="mr-2 font-medium uppercase text-muted-foreground">{channel.channel}</span>
                    <span className="break-all">{channel.target}</span>
                  </div>
                  <form action={deleteNotificationAction}>
                    <input type="hidden" name="channelId" value={channel.id} />
                    <Button type="submit" variant="ghost" size="sm">{lang === "zh" ? "删除" : "Remove"}</Button>
                  </form>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
