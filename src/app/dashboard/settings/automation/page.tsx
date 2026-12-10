import { getReadyDb, db } from "@/db";
import { orgs, automationAuthorizations } from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { pauseSendingAction, resumeSendingAction, revokeAutomationAuthAction, saveDunningInstructionAction } from "@/app/actions";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, Button, Badge } from "@/components/ui";
import { getLang, createT } from "@/i18n";
import { getCurrentUser } from "@/lib/security/authz";
import { ERROR_KEYS } from "../error-keys";
import { SettingsTabs } from "../settings-tabs";

export const dynamic = "force-dynamic";

export default async function AutomationPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await getReadyDb();
  const sp = await searchParams;
  const lang = await getLang();
  const t = createT(lang);
  const errorKey = sp.error ? ERROR_KEYS[sp.error] : undefined;
  const current = await getCurrentUser();
  const [org] = current
    ? await db.select().from(orgs).where(eq(orgs.ownerUserId, current.user.id)).limit(1)
    : [];
  const autoAuths = org
    ? await db.select().from(automationAuthorizations).where(eq(automationAuthorizations.orgId, org.id)).orderBy(desc(automationAuthorizations.createdAt)).limit(20)
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("st.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("st.subAutomation")}</p>
      </div>
      <SettingsTabs active="automation" />

      {errorKey && (
        <div className="rounded-lg border border-warning/25 bg-warning/10 p-4 text-sm text-warning">
          {t(errorKey)}
        </div>
      )}

      {org && (
        <Card>
          <CardHeader>
            <CardTitle>{lang === "zh" ? "付款提醒说明" : "Payment reminder instructions"}</CardTitle>
          </CardHeader>
          <CardContent>
            <form action={saveDunningInstructionAction} className="flex flex-wrap items-center gap-3">
              <label htmlFor="dunning-instruction">{lang === "zh" ? "附加说明" : "Include an instruction"}</label>
              <select id="dunning-instruction" name="instruction" defaultValue={org.dunningInstruction ?? ""} className="rounded-md border border-input bg-background px-3 py-2 text-sm">
                <option value="">{lang === "zh" ? "无附加说明" : "None"}</option>
                <option value="contact_billing">{lang === "zh" ? "联系财务团队" : "Contact the billing team"}</option>
                <option value="include_po">{lang === "zh" ? "回复时注明采购订单号" : "Include the purchase order number"}</option>
                <option value="verify_invoice">{lang === "zh" ? "核对发票明细" : "Review the invoice details"}</option>
              </select>
              <Button type="submit" size="sm">{lang === "zh" ? "保存" : "Save"}</Button>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{lang === "zh" ? "自动发送授权" : "Automatic sending authorizations"}</CardTitle>
          <CardDescription>
            {lang === "zh"
              ? "每个类别一份授权；扩大范围的改动会自动挂起授权并把事件退回审批。"
              : "One authorization per category; any scope-widening change suspends it and returns events to manual approval."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {org?.sendingStatus === "active" ? (
              <form action={pauseSendingAction}>
                <Button type="submit" variant="outline" size="sm">{lang === "zh" ? "暂停所有自动发送" : "Pause all automatic sending"}</Button>
              </form>
            ) : org?.sendingStatus === "user_paused" ? (
              <form action={resumeSendingAction}>
                <Button type="submit" variant="outline" size="sm">{lang === "zh" ? "恢复自动发送" : "Resume automatic sending"}</Button>
              </form>
            ) : (
              <div className="rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {lang === "zh"
                  ? `发送已被平台锁定（${org?.sendingStatus ?? "unknown"}）。用户不能自行恢复，请联系支持。`
                  : `Sending is locked by the platform (${org?.sendingStatus ?? "unknown"}). Users cannot resume it; contact support.`}
              </div>
            )}
            <a href="/api/automation-authorizations/export">
              <Button type="button" variant="outline" size="sm">{lang === "zh" ? "导出授权历史" : "Export authorization history"}</Button>
            </a>
          </div>
          <div className="divide-y divide-border rounded-lg border border-border">
            {autoAuths.length === 0 && (
              <p className="p-4 text-sm text-muted-foreground">
                {lang === "zh" ? "尚无自动发送授权记录。" : "No automatic-sending authorizations yet."}
              </p>
            )}
            {autoAuths.map((auth) => (
              <div key={auth.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium capitalize">{auth.category.replace("_", " ")}</p>
                    <Badge variant={auth.status === "active" ? "success" : "muted"}>{auth.status}</Badge>
                    {auth.suspendReason && <span className="text-[11px] text-destructive">{auth.suspendReason}</span>}
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {new Date(auth.createdAt).toLocaleString()} · sha256 {auth.snapshotSha256.slice(0, 12)}…
                  </p>
                </div>
                {auth.status === "active" && (
                  <form action={revokeAutomationAuthAction}>
                    <input type="hidden" name="authorizationId" value={auth.id} />
                    <Button type="submit" variant="outline" size="sm">{lang === "zh" ? "撤销" : "Revoke"}</Button>
                  </form>
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
