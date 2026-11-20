import { redirect } from "next/navigation";
import Link from "next/link";
import { getReadyDb, db } from "@/db";
import { dunningEvents, dunningRules, invoices, customers } from "@/db/schema";
import { and, eq, inArray, desc } from "drizzle-orm";
import { getSessionOrg } from "@/lib/org";
import { formatMoney, daysBetween } from "@/lib/utils";
import { approveEventAction, skipEventAction, holdEventAction, batchApproveAction } from "@/app/actions";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, Table, Th, Td, Badge, Button } from "@/components/ui";
import { InfoHint } from "@/components/ui/info-hint";
import { getLang, createT, type DictKey } from "@/i18n";
import { businessSendEnabled } from "@/lib/ops-switches";

export const dynamic = "force-dynamic";

const TONE_BADGE: Record<string, "info" | "warning" | "danger"> = {
  friendly: "info",
  firm: "warning",
  final: "danger",
};

export default async function ApprovalsPage() {
  await getReadyDb();
  const lang = await getLang();
  const t = createT(lang);
  const sendingPaused = !businessSendEnabled();
  const so = await getSessionOrg();
  if (!so) redirect("/login");

  const rows = await db
    .select({ ev: dunningEvents, rule: dunningRules, inv: invoices, cust: customers })
    .from(dunningEvents)
    .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
    .innerJoin(invoices, eq(invoices.id, dunningEvents.invoiceId))
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .where(and(inArray(dunningEvents.status, ["awaiting_approval", "pending"]), eq(dunningRules.orgId, so.org.id)))
    .orderBy(desc(dunningEvents.scheduledAt))
    .limit(50);

  const awaiting = rows.filter((r) => r.ev.status === "awaiting_approval").length;
  const queued = rows.filter((r) => r.ev.status === "pending").length;
  // Anti-pileup: batch-approve counts per tone (pause checks still run per invoice)
  const toneCounts: Record<string, number> = {};
  for (const r of rows) {
    if (r.ev.status !== "awaiting_approval") continue;
    toneCounts[r.rule.tone] = (toneCounts[r.rule.tone] ?? 0) + 1;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("ap.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("ap.sub", { awaiting, queued })}</p>
      </div>

      {sendingPaused && (
        <div className="rounded-xl border border-warning/25 bg-warning/10 px-4 py-3 text-sm text-warning">
          {lang === "zh"
            ? "审核期间业务发送已暂停：催收邮件、审批发送和通知均不会发出。认证邮件不受影响。"
            : "Business sending is paused during review: collection emails, approvals and notifications will not be sent. Authentication email is unaffected."}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("ap.queueTitle", { count: rows.length })}</CardTitle>
          <CardDescription>{t("ap.batchHint")}</CardDescription>
          {awaiting > 0 && (
            <div className="flex flex-wrap gap-2 pt-2">
              {Object.entries(toneCounts).filter(([, n]) => n > 0).map(([tone, n]) => (
                <form key={tone} action={batchApproveAction}>
                  <input type="hidden" name="tone" value={tone} />
                  {rows.filter((row) => row.rule.tone === tone && row.ev.status === "awaiting_approval").map((row) => <input key={row.ev.id} type="hidden" name="eventId" value={row.ev.id} />)}
                  <Button type="submit" variant="outline" size="sm" disabled={sendingPaused}>{t("ap.batchAll", { tone: t(`tone.${tone}` as DictKey), count: n })}</Button>
                </form>
              ))}
            </div>
          )}
        </CardHeader>
        <CardContent>
          <Table>
            <thead>
              <tr>
                <Th>{t("ap.thCustomer")}</Th><Th>{t("ap.thInvoice")}</Th><Th>{t("ap.thRule")}</Th>
                <Th>{t("ap.thTone")}<InfoHint text={t("ap.hintTone")} className="ml-1" /></Th><Th>{t("ap.thOverdue")}</Th><Th>{t("ap.thStatus")}</Th><Th className="text-right">{t("ap.thAction")}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ ev, rule, inv, cust }) => {
                const over = Math.max(0, daysBetween(new Date(), inv.dueDate));
                return (
                  <tr key={ev.id}>
                    <Td>
                      <span className="font-medium">{cust.name ?? "—"}</span>
                      <span className="block text-xs text-muted-foreground">{cust.email}</span>
                    </Td>
                    <Td className="text-muted-foreground">{formatMoney(inv.amountRemaining, inv.currency)}</Td>
                    <Td className="text-xs text-muted-foreground">
                      {t("ap.ruleLabel", { category: t(`category.${rule.category}` as DictKey), offset: rule.offsetDays })}
                    </Td>
                    <Td><Badge variant={TONE_BADGE[rule.tone] ?? "muted"}>{t(`tone.${rule.tone}` as DictKey)}</Badge></Td>
                    <Td>{t("ap.day", { days: over })}</Td>
                    <Td>
                      <Badge variant={ev.status === "awaiting_approval" ? "warning" : "info"}>
                        {t(`status.${ev.status}` as DictKey)}
                      </Badge>
                    </Td>
                    <Td>
                      <div className="flex justify-end gap-2">
                        <form action={approveEventAction}>
                          <input type="hidden" name="eventId" value={ev.id} />
                          <Button variant="success" size="sm" type="submit" disabled={sendingPaused}>{t("ap.approve")}</Button>
                        </form>
                        <form action={holdEventAction}>
                          <input type="hidden" name="eventId" value={ev.id} />
                          <button type="submit" className="px-1 py-1 text-xs font-medium text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline">{t("ap.hold")}</button>
                        </form>
                        <form action={skipEventAction}>
                          <input type="hidden" name="eventId" value={ev.id} />
                          <button type="submit" className="px-1 py-1 text-xs font-medium text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline">{t("ap.skip")}</button>
                        </form>
                      </div>
                    </Td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr><Td colSpan={7} className="py-8 text-center text-muted-foreground">
                  <p>{t("ap.empty")}</p>
                  <Link href="/dashboard" className="mt-2 inline-block text-xs font-medium text-primary hover:underline">{t("ap.emptyCta")}</Link>
                </Td></tr>
              )}
            </tbody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}




