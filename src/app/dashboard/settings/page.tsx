import { getReadyDb, db } from "@/db";
import { auth } from "@/auth";
import { orgs, stripeConnections } from "@/db/schema";
import { eq } from "drizzle-orm";
import { saveOrgAction, simulateConnectAction, disconnectAction, saveNotificationAction, runBackfillAction } from "@/app/actions";
import { getStripeMode } from "@/lib/stripe/provider";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, Button, Badge, Input, Label } from "@/components/ui";
import { getLang, createT, type DictKey } from "@/i18n";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  await getReadyDb();
  const lang = await getLang();
  const t = createT(lang);
  const session = await auth();
  const [org] = session
    ? await db.select().from(orgs).where(eq(orgs.ownerUserId, session.user!.id!)).limit(1)
    : [];
  const [conn] = org
    ? await db.select().from(stripeConnections).where(eq(stripeConnections.orgId, org.id)).limit(1)
    : [undefined];
  const mode = getStripeMode();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("st.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("st.sub")}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("st.orgTitle")}</CardTitle>
          <CardDescription>{t("st.orgDesc")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form action={saveOrgAction} className="grid max-w-xl gap-4 sm:grid-cols-2">
            <div>
              <Label>{t("st.brandName")}</Label>
              <Input name="brandName" defaultValue={org?.brandName ?? ""} className="mt-1" />
            </div>
            <div>
              <Label>{t("st.replyTo")}</Label>
              <Input name="replyToEmail" type="email" defaultValue={org?.replyToEmail ?? ""} className="mt-1" />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit">{t("st.saveOrg")}</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("bf.importBtn")}</CardTitle>
          <CardDescription>{t("bf.importDesc")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form action={runBackfillAction}>
            <Button type="submit" variant="outline" disabled={conn?.status !== "active"}>{t("bf.importBtn")}</Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            {t("st.connTitle")}
            <Badge variant={conn?.status === "active" ? "success" : "muted"}>
              {t(`connStatus.${conn?.status ?? "disconnected"}` as DictKey)}
            </Badge>
          </CardTitle>
          <CardDescription>{mode === "mock" ? t("st.connDescMock") : t("st.connDescLive")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid max-w-xl gap-3 text-sm text-muted-foreground">
            <div className="flex justify-between border-b border-border/60 pb-2">
              <span>{t("st.account")}</span>
              <span className="font-mono text-xs">{conn?.stripeAccountId ?? "—"}</span>
            </div>
            <div className="flex justify-between border-b border-border/60 pb-2">
              <span>{t("st.scope")}</span>
              <span>{conn?.scope ?? "—"}</span>
            </div>
            <div className="flex justify-between border-b border-border/60 pb-2">
              <span>{t("st.lastSync")}</span>
              <span>{conn?.lastSyncAt ? new Date(conn.lastSyncAt).toLocaleString() : t("common.never")}</span>
            </div>
          </div>

          <div className="flex gap-2">
            {conn?.status === "active" ? (
              <form action={disconnectAction}>
                <Button variant="outline" type="submit">{t("st.disconnect")}</Button>
              </form>
            ) : mode === "mock" ? (
              <form action={simulateConnectAction}>
                <Button type="submit">{t("st.connectSim")}</Button>
              </form>
            ) : (
              <a href="/api/stripe/oauth/start">
                <Button type="button">{t("st.connectLive")}</Button>
              </a>
            )}
          </div>

          <div className="rounded-lg border border-dashed border-input bg-muted p-4 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">{t("st.webhookTitle")}</p>
            <code className="mt-1 block font-mono">{appUrl}/api/webhooks/stripe/connect</code>
          </div>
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
                <option value="email">Email digest</option>
                <option value="telegram">Telegram</option>
              </select>
            </div>
            <div className="flex-1">
              <Label>{t("st.notifTarget")}</Label>
              <Input name="target" placeholder="you@company.com or 123456789" className="mt-1" />
            </div>
            <Button type="submit">{t("st.notifAdd")}</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}



