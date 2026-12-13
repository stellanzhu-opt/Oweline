import { redirect } from "next/navigation";
import { getReadyDb, db } from "@/db";
import { emailOutbox } from "@/db/schema";
import { desc, eq, sql, and } from "drizzle-orm";
import { getSessionOrg } from "@/lib/org";
import { Card, CardContent, CardHeader, CardTitle, Table, Th, Td, Badge } from "@/components/ui";
import { FilterTabs } from "@/components/filter-tabs";
import { getLang, createT, type DictKey } from "@/i18n";
import { sanitizeEmailPreview } from "@/lib/email/sanitize";

export const dynamic = "force-dynamic";

const OUTBOX_STATUSES = ["sent", "manual_sent", "sending", "queued", "delivered", "delivery_delayed", "bounced", "complained", "unknown", "failed"] as const;

const OUTBOX_VARIANT: Record<string, "success" | "warning" | "danger" | "muted" | "info"> = {
  sent: "info",
  manual_sent: "info",
  sending: "warning",
  queued: "info",
  delivered: "success",
  delivery_delayed: "warning",
  bounced: "danger",
  complained: "danger",
  unknown: "warning",
  failed: "danger",
};

export default async function OutboxPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await getReadyDb();
  const sp = await searchParams;
  const status = sp.status && (OUTBOX_STATUSES as readonly string[]).includes(sp.status) ? sp.status : undefined;
  const lang = await getLang();
  const t = createT(lang);
  const so = await getSessionOrg();
  if (!so) redirect("/login");

  const [rows, statusCounts] = await Promise.all([
    db.select().from(emailOutbox).where(and(eq(emailOutbox.orgId, so.org.id), status ? eq(emailOutbox.status, status) : undefined)).orderBy(desc(emailOutbox.createdAt)).limit(100),
    db.select({ status: emailOutbox.status, count: sql<number>`cast(count(*) as int)` }).from(emailOutbox).where(eq(emailOutbox.orgId, so.org.id)).groupBy(emailOutbox.status),
  ]);

  const countMap = new Map(statusCounts.map((r) => [r.status, r.count]));
  const total = statusCounts.reduce((s, r) => s + r.count, 0);

  const filterItems = [
    { value: "", label: lang === "zh" ? "全部" : "All", count: total },
    ...OUTBOX_STATUSES
      .filter((s) => (countMap.get(s) ?? 0) > 0)
      .map((s) => ({ value: s, label: s === "sent"
        ? (lang === "zh" ? "服务商已接受" : "Accepted by provider")
        : t(`status.${s}` as DictKey), count: countMap.get(s) ?? 0 })),
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("ob.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("ob.sub")}</p>
      </div>

      {filterItems.length > 1 && (
        <FilterTabs items={filterItems} activeValue={status ?? ""} basePath="/dashboard/outbox" />
      )}

      <Card>
        <CardHeader><CardTitle>{t("ob.count", { count: rows.length })}</CardTitle></CardHeader>
        <CardContent>
          <Table>
            <thead>
              <tr><Th>From</Th><Th>{t("ob.thTo")}</Th><Th>{t("ob.thSubject")}</Th><Th>Reply-To</Th><Th>{lang === "zh" ? "通道" : "Transport"}</Th><Th>{t("ob.thSent")}</Th><Th>{t("ob.thStatus")}</Th><Th>{t("ob.thPreview")}</Th></tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id}>
                  <Td className="max-w-48 break-all text-xs">{m.fromEmail ?? "—"}</Td>
                  <Td>{m.toEmail}</Td>
                  <Td className="max-w-xs truncate font-medium">{m.subject}</Td>
                  <Td className="max-w-48 break-all text-xs">{m.replyToEmail ?? "—"}</Td>
                  <Td className="text-xs">
                    <div>{m.transportKind.replaceAll("_", " ")}</div>
                    <div className="text-muted-foreground">r{m.identityRevision}{m.credentialVersion ? ` · c${m.credentialVersion}` : ""}</div>
                  </Td>
                  <Td className="text-muted-foreground">{new Date(m.createdAt).toLocaleString()}</Td>
                  <Td>
                    <Badge variant={OUTBOX_VARIANT[m.status] ?? "muted"}>
                      {m.status === "sent"
                        ? (lang === "zh" ? "服务商已接受" : "Accepted by provider")
                        : t(`status.${m.status}` as DictKey)}
                    </Badge>
                      {m.status === "unknown" && <p className="mt-1 max-w-48 text-xs text-muted-foreground">
                        {lang === "zh" ? "请在服务商核对投递状态后再决定下一步。" : "Check the provider's delivery record before following up."}
                      </p>}
                  </Td>
                  <Td>
                    <details>
                      <summary className="inline-flex cursor-pointer items-center rounded-md border border-input px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted">
                        {t("ob.view")}
                      </summary>
                      <iframe
                        title={`Email preview: ${m.subject}`}
                        sandbox=""
                        srcDoc={sanitizeEmailPreview(m.html)}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className="mt-2 h-[36rem] w-[36rem] max-w-full rounded border border-border bg-white"
                      />
                    </details>
                  </Td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr><Td colSpan={8} className="py-8 text-center text-muted-foreground">{t("ob.empty")}</Td></tr>
              )}
            </tbody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

