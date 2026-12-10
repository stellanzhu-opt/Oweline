import { getReadyDb, db } from "@/db";
import { invoices, orgs, stripeConnections, webhookEndpoints } from "@/db/schema";
import { asc, count, desc, eq, inArray } from "drizzle-orm";
import { cookies } from "next/headers";
import { simulateConnectAction, disconnectAction, runBackfillAction, connectByoKeyAction, createWebhookEndpointAction, deleteWebhookEndpointAction, testWebhookEndpointAction } from "@/app/actions";
import { getStripeMode } from "@/lib/stripe/provider";
import { isLocalMockDeveloperMode } from "@/lib/stripe/mode";
import { getAppUrl } from "@/lib/app-url";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, Button, Badge, Input, Label } from "@/components/ui";
import { getLang, createT, type DictKey } from "@/i18n";
import { getCurrentUser } from "@/lib/security/authz";
import { getOrgTier } from "@/lib/plans/plan";
import {
  hasActiveConnection,
  isUsableActiveConnection,
  primaryConnection,
} from "@/lib/stripe/account";
import { ERROR_KEYS } from "../error-keys";
import { SettingsTabs } from "../settings-tabs";
import { UpgradeGate } from "@/components/upgrade-gate";
import { upgradePlanForConnectionLimit } from "@/lib/plans/access-policy";
import { stripeSyncState } from "@/lib/stripe/connection-sync";

export const dynamic = "force-dynamic";

export default async function ConnectionsPage({ searchParams }: { searchParams: Promise<{ error?: string; connected?: string; warning?: string }> }) {
  await getReadyDb();
  const sp = await searchParams;
  const lang = await getLang();
  const t = createT(lang);
  const errorKey = sp.error ? ERROR_KEYS[sp.error] : undefined;
  const current = await getCurrentUser();
  const [org] = current
    ? await db.select().from(orgs).where(eq(orgs.ownerUserId, current.user.id)).limit(1)
    : [];
  const conns = org
    ? await db.select().from(stripeConnections).where(eq(stripeConnections.orgId, org.id)).orderBy(asc(stripeConnections.createdAt))
    : [];
  const conn = primaryConnection(conns);
  const invoiceCounts = conns.length > 0
    ? await db.select({ connectionId: invoices.connectionId, count: count() }).from(invoices)
      .where(inArray(invoices.connectionId, conns.map(({ id }) => id))).groupBy(invoices.connectionId)
    : [];
  const invoicesByConnection = new Map(invoiceCounts.map(({ connectionId, count }) => [connectionId, count]));
  const activeConnectionCount = conns.filter(isUsableActiveConnection).length;
  const hasActiveConn = hasActiveConnection(conns);
  const tier = org ? (await getOrgTier(org.id)).tier : null;
  const connectionUpgradePlan = tier
    ? upgradePlanForConnectionLimit(tier.id, activeConnectionCount)
    : "growth";
  const connectionLimitReached = Boolean(tier && activeConnectionCount >= tier.maxStripeConnections);
  const webhooks = org
    ? await db.select().from(webhookEndpoints).where(eq(webhookEndpoints.orgId, org.id)).orderBy(desc(webhookEndpoints.createdAt))
    : [];
  const newWebhookSecret = (await cookies()).get("cr_webhook_secret")?.value ?? null;
  const mode = getStripeMode();
  const appUrl = getAppUrl();
  const devMode = isLocalMockDeveloperMode();

  // BYO connections need a tenant-scoped URL: merchant-owned Stripe webhooks
  // carry no account id, so the path identifies the workspace.
  const webhookUrl = conn
    ? `${appUrl}/api/webhooks/stripe/connect/${conn.id}`
    : `${appUrl}/api/webhooks/stripe/connect`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("st.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("st.subConnections")}</p>
      </div>
      <SettingsTabs active="connections" />

      {errorKey && (
        <div className="rounded-lg border border-warning/25 bg-warning/10 p-4 text-sm text-warning">
          {t(errorKey)}
        </div>
      )}
      {sp.connected === "1" && (
        <div className="rounded-lg border border-success/25 bg-success/10 p-4 text-sm text-success">
          {t("st.connected")}
        </div>
      )}
      {sp.warning === "webhook_missing" && (
        <div className="rounded-lg border border-warning/25 bg-warning/10 p-4 text-sm text-warning">
          {t("st.warningWebhook")}
        </div>
      )}
      {sp.warning === "first_sync_failed" && (
        <div className="rounded-lg border border-warning/25 bg-warning/10 p-4 text-sm text-warning">
          {t("st.warningFirstSync")}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            {t("st.connTitle")}
            <Badge variant={hasActiveConn ? "success" : "muted"}>
              {t(`connStatus.${hasActiveConn ? "active" : (conn?.status ?? "disconnected")}` as DictKey)}
            </Badge>
          </CardTitle>
          <CardDescription>{mode === "mock" ? t("st.connDescMock") : t("st.connDescLive")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-muted-foreground">
            {t("st.connectionsUsed", { used: activeConnectionCount, max: tier?.maxStripeConnections ?? 1 })}
          </p>
          {connectionLimitReached && connectionUpgradePlan && (
            <UpgradeGate
              lang={lang}
              currentPlan={tier?.label ?? "Read-only"}
              requiredPlan={connectionUpgradePlan === "growth" ? "Growth" : "Scale"}
              featureName={lang === "zh" ? "连接更多 Stripe 账户" : "Connect more Stripe accounts"}
              description={lang === "zh"
                ? `当前套餐最多连接 ${tier?.maxStripeConnections ?? 1} 个 Stripe 账户。升级后可增加账户数量，已有数据不会被删除。`
                : `Your current plan allows ${tier?.maxStripeConnections ?? 1} Stripe account(s). Upgrading adds capacity without deleting existing data.`}
              highlights={lang === "zh"
                ? ["更多 Stripe 账户", "统一审批与发件队列", "原账户数据继续保留"]
                : ["More Stripe accounts", "One approval and outbox workflow", "Existing data remains intact"]}
            />
          )}
          {connectionLimitReached && !connectionUpgradePlan && (
            <div className="rounded-xl border border-warning/25 bg-warning/10 p-3 text-xs text-warning">
              {lang === "zh" ? "已达到当前最高套餐上限。请联系销售调整账户容量。" : "The highest plan limit is reached. Contact sales to adjust account capacity."}
            </div>
          )}
          <div className="max-w-2xl divide-y divide-border rounded-lg border border-border">
            {conns.length === 0 && (
              <p className="p-4 text-sm text-muted-foreground">{t("st.noConnections")}</p>
            )}
            {conns.map((row) => (
              <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-medium">{row.label || row.stripeAccountId || t("st.untitledAccount")}</p>
                    <Badge variant={row.status === "active" ? "success" : "muted"}>
                      {t(`connStatus.${row.status}` as DictKey)}
                    </Badge>
                    {row.sendLockedReason === "plan_stripe_connection_limit" && (
                      <Badge variant="warning">{lang === "zh" ? "超出套餐，只读保留" : "Plan locked · read-only"}</Badge>
                    )}
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">{row.stripeAccountId ?? "—"}</p>
                  <code className="mt-1 block break-all text-[11px] text-muted-foreground">{`${appUrl}/api/webhooks/stripe/connect/${row.id}`}</code>
                  <p className="text-[11px] text-muted-foreground">
                    {t("st.lastSync")}: {row.lastSyncAt ? new Date(row.lastSyncAt).toLocaleString() : t("common.never")}
                    {" · "}
                    {row.webhookSecretEncrypted ? t("st.webhookConfigured") : t("st.webhookMissing")}
                  </p>
                  {row.status === "active" && (
                    <p className="text-[11px] text-muted-foreground">
                      {t(`st.syncState.${stripeSyncState(row, invoicesByConnection.get(row.id) ?? 0)}`)}
                    </p>
                  )}
                </div>
                {row.status === "active" && (
                  <a className="text-sm text-primary underline" href={`/dashboard/settings/connections/recovery?connection=${row.id}`}>
                    {lang === "zh" ? "付款入口" : "Payment links"}
                  </a>
                )}
                <details className="min-w-0">
                  <summary className="inline-flex cursor-pointer list-none items-center rounded-md border border-input px-3 py-1.5 text-xs font-semibold text-destructive transition-colors hover:bg-destructive/5">
                    {t("st.disconnect")}
                  </summary>
                  <div className="mt-2 max-w-sm rounded-lg border border-warning/30 bg-warning/5 p-3">
                    <p className="text-xs font-semibold text-foreground">{t("st.disconnectTitle")}</p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">{t("st.disconnectBody")}</p>
                    <form action={disconnectAction} className="mt-3">
                      <input type="hidden" name="connectionId" value={row.id} />
                      <Button variant="outline" size="sm" type="submit">{t("st.disconnect")}</Button>
                    </form>
                  </div>
                </details>
              </div>
            ))}
          </div>

          {mode === "mock" && devMode && !hasActiveConn && (
            <form action={simulateConnectAction}>
              <Button type="submit" variant="outline">{t("st.connectSim")}</Button>
            </form>
          )}

          {!hasActiveConn && <div className="rounded-lg border border-dashed border-input bg-muted p-4 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">{t("st.webhookTitle")}</p>
            <code className="mt-1 block break-all font-mono">{webhookUrl}</code>
          </div>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("bf.importBtn")}</CardTitle>
          <CardDescription>{t("bf.importDesc")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form action={runBackfillAction}>
            <select name="connectionId" defaultValue={conn?.id} aria-label={lang === "zh" ? "Stripe 连接" : "Stripe connection"} className="mr-2 rounded border border-border bg-background p-2 text-sm">
              {conns.filter(isUsableActiveConnection).map((item) => <option key={item.id} value={item.id}>{item.label ?? item.stripeAccountId}</option>)}
            </select>
            <Button type="submit" variant="outline" disabled={!hasActiveConn}>{t("bf.importBtn")}</Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("st.byoTitle")}</CardTitle>
          <CardDescription>{t("st.byoDesc")}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="max-w-2xl space-y-4 rounded-xl border border-border bg-card p-5">
            <div className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">
              <p className="font-medium text-foreground">{t("st.byoStepsTitle")}</p>
              <ol className="mt-2 list-decimal space-y-1 pl-4">
                <li>{t("st.byoStep1")}</li>
                <li>{t("st.byoStep2")}</li>
                <li>{t("st.byoStep3")}</li>
              </ol>
              <a
                className="mt-2 inline-block font-medium text-primary underline underline-offset-2"
                href="https://dashboard.stripe.com/apikeys/create?name=Oweline&permissions%5B%5D=invoice_read&permissions%5B%5D=customer_read&permissions%5B%5D=charge_read"
                target="_blank"
                rel="noreferrer noopener"
              >
                {lang === "zh" ? "打开 Stripe 受限密钥创建页" : "Open Stripe restricted key page"}
              </a>
            </div>
            <div className="rounded-lg border border-border bg-muted/40 p-4 text-xs leading-5 text-muted-foreground">
              <p className="font-semibold text-foreground">{t("st.byoIntroTitle")}</p>
              <p className="mt-2">{t("st.byoIntroBody")}</p>
              <p className="mt-2">{t("st.byoIntroSync")}</p>
              <p className="mt-2">{t("st.byoIntroRevoke")}</p>
              <p className="mt-3 text-[11px] text-muted-foreground/80">
                {lang === "zh"
                  ? "说明：连接检查只能确认密钥可用；实际权限范围由你在 Stripe 中创建受限密钥时决定。"
                  : "Note: our connection check can only confirm that the key works; the actual permission scope is what you granted when creating the restricted key in Stripe."}
              </p>
            </div>
            <form action={connectByoKeyAction} className="space-y-3">
              <div>
                <Label htmlFor="byo-label">{t("st.accountLabel")}</Label>
                <Input id="byo-label" name="label" placeholder="Acme Inc." className="mt-1" />
              </div>
              <div>
                <Label htmlFor="byo-api-key">{t("st.byoApiKey")}</Label>
                <Input
                  id="byo-api-key"
                  name="apiKey"
                  required
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="rk_live_…"
                  className="mt-1 font-mono text-xs"
                />
                <p className="mt-1 text-xs text-muted-foreground">{t("st.byoApiKeyHint")}</p>
              </div>
              <div>
                <Label htmlFor="byo-webhook-secret">{t("st.byoWebhookSecret")}</Label>
                <Input
                  id="byo-webhook-secret"
                  name="webhookSecret"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="whsec_…"
                  className="mt-1 font-mono text-xs"
                />
                <p className="mt-1 text-xs text-muted-foreground">{t("st.byoWebhookHint")}</p>
              </div>
              <label className="flex items-start gap-2 text-xs text-muted-foreground">
                <input type="checkbox" name="stripeLiveConfirm" className="mt-0.5 h-4 w-4 shrink-0 rounded border-input" />
                <span>{t("st.byoConfirmLive")}</span>
              </label>
              <Button type="submit">{t("st.byoConnect")}</Button>
            </form>
          </div>
        </CardContent>
      </Card>

      <Card>
          <CardHeader>
            <CardTitle>{t("st.webhookOutTitle")}</CardTitle>
            <CardDescription>{t("st.webhookOutDesc")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {tier?.outboundWebhooks ? (
              <>
            {newWebhookSecret && (
              <div className="rounded-lg border border-success/30 bg-success/10 p-3 text-xs">
                <p className="font-semibold text-success">{t("st.webhookSecretOnce")}</p>
                <code className="mt-1 block break-all font-mono text-foreground">{newWebhookSecret}</code>
              </div>
            )}
            <div className="divide-y divide-border rounded-lg border border-border">
              {webhooks.length === 0 && <p className="p-4 text-sm text-muted-foreground">{t("st.webhookNone")}</p>}
              {webhooks.map((endpoint) => (
                <div key={endpoint.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{endpoint.url}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {endpoint.events.join(", ")}
                      {" · "}
                      {endpoint.lastDeliveryAt
                        ? `${t("st.webhookLastDelivery")} ${new Date(endpoint.lastDeliveryAt).toLocaleString()}`
                        : t("st.webhookNoDelivery")}
                    </p>
                    {endpoint.lastError && <p className="text-[11px] text-destructive">{endpoint.lastError}</p>}
                  </div>
                  <div className="flex gap-2">
                    <form action={testWebhookEndpointAction}>
                      <input type="hidden" name="endpointId" value={endpoint.id} />
                      <Button type="submit" size="sm" variant="outline">{t("st.webhookTest")}</Button>
                    </form>
                    <form action={deleteWebhookEndpointAction}>
                      <input type="hidden" name="endpointId" value={endpoint.id} />
                      <Button type="submit" size="sm" variant="outline">{t("common.delete")}</Button>
                    </form>
                  </div>
                </div>
              ))}
            </div>
            <form action={createWebhookEndpointAction} className="space-y-3">
              <div>
                <Label htmlFor="webhook-url">{t("st.webhookUrl")}</Label>
                <Input id="webhook-url" name="url" placeholder="https://example.com/hooks/oweline" className="mt-1 font-mono text-xs" required />
              </div>
              <fieldset className="flex flex-wrap gap-3 text-xs">
                <legend className="mb-1 font-medium text-foreground">{t("st.webhookEvents")}</legend>
                {["invoice.paid", "invoice.dispute_opened", "dunning.paused", "approval.created"].map((event) => (
                  <label key={event} className="flex items-center gap-1.5">
                    <input type="checkbox" name="events" value={event} className="h-3.5 w-3.5 rounded border-input" />
                    <code>{event}</code>
                  </label>
                ))}
              </fieldset>
              <Button type="submit" size="sm">{t("st.webhookAdd")}</Button>
            </form>
              </>
            ) : (
              <UpgradeGate
                lang={lang}
                currentPlan={tier?.label ?? "Read-only"}
                requiredPlan="Growth"
                featureName={lang === "zh" ? "出站 Webhook" : "Outbound webhooks"}
                description={lang === "zh"
                  ? "把发票已付、争议、暂停和审批事件实时推送到你的系统。Starter 可查看功能，但不能创建或投递 Webhook。"
                  : "Push invoice-paid, dispute, pause and approval events into your systems. Starter can review the feature but cannot create or deliver webhooks."}
                highlights={lang === "zh"
                  ? ["签名请求", "自动重试与失败记录", "最多 10,000 次投递/月"]
                  : ["Signed requests", "Automatic retries and failure logs", "Up to 10,000 deliveries/month"]}
              />
            )}
          </CardContent>
        </Card>
    </div>
  );
}

