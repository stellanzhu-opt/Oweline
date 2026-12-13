import { getReminderRecoveryLink } from "@/lib/stripe/recovery-links";
import { redirect } from "next/navigation";
import Link from "next/link";
import { getReadyDb, db } from "@/db";
import { copilotDraftVersions, dunningEvents, dunningRules, invoices, customers, paymentFailures, stripeConnections, suppressionList } from "@/db/schema";
import { and, eq, inArray, desc, isNull, sql } from "drizzle-orm";
import { getSessionOrg } from "@/lib/org";
import { formatMoney, daysBetween } from "@/lib/utils";
import { approveEventAction, skipEventAction, holdEventAction, batchApproveAction } from "@/app/actions";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, Table, Th, Td, Badge, Button } from "@/components/ui";
import { InfoHint } from "@/components/ui/info-hint";
import { CopyButton } from "@/components/copy-button";
import { getLang, createT, type DictKey } from "@/i18n";
import { businessSendEnabled } from "@/lib/ops-switches";
import { getOrgTier, isReadOnly } from "@/lib/plans/plan";
import { canConfirmManualReminder, manualReminderDraft, renderCopilotDraft } from "@/lib/dunning/manual-send";
import { copilotDraftsEnabled } from "@/lib/copilot/rollout";
import { hasLocalCollectionHold } from "@/lib/dunning/case-hold";
import { confirmManualReminderAction, createCopilotDraftAction } from "./manual-actions";
import { prepareReminderApproval } from "@/lib/dunning/engine";

export const dynamic = "force-dynamic";

const TONE_BADGE: Record<string, "info" | "warning" | "danger"> = {
  friendly: "info",
  firm: "warning",
  final: "danger",
};

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ manual?: string; copilotDraft?: string }> }) {
  await getReadyDb();
  const lang = await getLang();
  const t = createT(lang);
  const sendingPaused = !businessSendEnabled();
  const so = await getSessionOrg();
  if (!so) redirect("/login");
  const { manual, copilotDraft } = await searchParams;
  const { tier } = await getOrgTier(so.org.id);
  const manualEligible = !isReadOnly(tier) && tier.features.approvals && tier.maxRecipientsPerEmail > 0;
  const mayGenerate = manualEligible && copilotDraftsEnabled(so.org.id);

  const rows = await db
    .select({ ev: dunningEvents, rule: dunningRules, inv: invoices, cust: customers, connection: stripeConnections })
    .from(dunningEvents)
    .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
    .innerJoin(invoices, eq(invoices.id, dunningEvents.invoiceId))
    .innerJoin(stripeConnections, eq(stripeConnections.id, invoices.connectionId))
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .where(and(inArray(dunningEvents.status, ["awaiting_approval", "pending", "paused", "manual_sent"]), eq(dunningRules.orgId, so.org.id),
      eq(stripeConnections.orgId, so.org.id)))
    .orderBy(sql`case when ${dunningEvents.status} = 'manual_sent' then 1 else 0 end`, desc(dunningEvents.scheduledAt))
    .limit(50);
  const versions = manualEligible && rows.length ? await db.select().from(copilotDraftVersions).where(and(
    eq(copilotDraftVersions.orgId, so.org.id), inArray(copilotDraftVersions.eventId, rows.map(({ ev }) => ev.id)),
  )).orderBy(desc(copilotDraftVersions.createdAt)).limit(250) : [];
  const failures = rows.length ? await db.select().from(paymentFailures).where(and(
    inArray(paymentFailures.invoiceId, rows.map(({ inv }) => inv.id)), isNull(paymentFailures.resolvedAt),
  )).orderBy(desc(paymentFailures.occurredAt)) : [];
  const suppressed = rows.length ? await db.select({ email: suppressionList.email }).from(suppressionList)
    .where(and(eq(suppressionList.orgId, so.org.id), inArray(suppressionList.email, rows.map(({ cust }) => cust.email.trim().toLowerCase())))) : [];
  const suppressedEmails = new Set(suppressed.map(({ email }) => email));
  const approvals = new Map(await Promise.all(rows.map(async ({ ev, rule, inv, cust }) => [
    ev.id, sendingPaused ? null : await prepareReminderApproval({ event: ev, rule, invoice: inv, customer: cust, org: so.org }),
  ] as const)));

  const awaiting = rows.filter((r) => r.ev.status === "awaiting_approval").length;
  const queued = rows.filter((r) => r.ev.status === "pending").length;
  // Anti-pileup: batch-approve counts per tone (pause checks still run per invoice)
  const toneCounts: Record<string, number> = {};
  for (const r of rows) {
    if (!approvals.get(r.ev.id)) continue;
    toneCounts[r.rule.tone] = (toneCounts[r.rule.tone] ?? 0) + 1;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("ap.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("ap.sub", { awaiting, queued })}</p>
      </div>

      {manual && (
        <p role="status" className="text-sm text-muted-foreground">
          {manual === "confirmed" || manual === "already_confirmed"
            ? lang === "zh" ? "已记录人工发送确认。" : "Manual send confirmation recorded."
            : manual === "draft_changed"
              ? lang === "zh" ? "草稿已变化。请重新审核当前内容。" : "The draft changed. Review the current version."
              : manual === "reconciliation_required"
                ? lang === "zh" ? "该收件人已有投递记录，请先核对发件箱。" : "Review the existing delivery in the outbox first."
                : lang === "zh" ? "当前账款无法确认人工发送。" : "Manual sending could not be confirmed for this invoice."}
        </p>
      )}
      {sendingPaused && (
        <div className="rounded-xl border border-warning/25 bg-warning/10 px-4 py-3 text-sm text-warning">
          {lang === "zh"
            ? "客户提醒发送已暂停。你仍可预览、复制草稿，并记录实际完成的人工发送。"
            : "Sending is paused. You can still preview and copy drafts and record a manual send after it happens."}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("ap.queueTitle", { count: rows.length })}</CardTitle>
          <CardDescription>{t("ap.batchHint")}</CardDescription>
          {!sendingPaused && awaiting > 0 && (
            <div className="flex flex-wrap gap-2 pt-2">
              {Object.entries(toneCounts).filter(([, n]) => n > 0).map(([tone, n]) => (
                <form key={tone} action={batchApproveAction}>
                  <input type="hidden" name="tone" value={tone} />
                  {rows.filter((row) => row.rule.tone === tone && approvals.get(row.ev.id)).map((row) => (
                    <span key={row.ev.id}>
                      <input type="hidden" name="eventId" value={row.ev.id} />
                      <input type="hidden" name={`reviewedHash:${row.ev.id}`} value={approvals.get(row.ev.id)?.hash} />
                    </span>
                  ))}
                  <Button type="submit" variant="outline" size="sm" disabled={sendingPaused}>{t("ap.batchAll", { tone: t(`tone.${tone}` as DictKey), count: n })}</Button>
                </form>
              ))}
            </div>
          )}
        </CardHeader>
        <CardContent>
          <Table>
            <thead className="hidden xl:table-header-group">
              <tr>
                <Th>{t("ap.thCustomer")}</Th><Th>{t("ap.thInvoice")}</Th><Th>{t("ap.thRule")}</Th>
                <Th>{t("ap.thTone")}<InfoHint text={t("ap.hintTone")} className="ml-1" /></Th><Th>{t("ap.thOverdue")}</Th><Th>{t("ap.thStatus")}</Th><Th className="text-right">{t("ap.thAction")}</Th>
              </tr>
            </thead>
            <tbody className="block w-full xl:table-row-group">
              {await Promise.all(rows.map(async ({ ev, rule, inv, cust, connection }) => {
                const approval = approvals.get(ev.id);
                const over = Math.max(0, daysBetween(new Date(), inv.dueDate));
                const primaryRecipient = cust.email.trim().toLowerCase();
                const base = manualEligible && canConfirmManualReminder(ev.status, ev.cancelReason) && !suppressedEmails.has(primaryRecipient)
                  && !inv.disputeOpen && !(await hasLocalCollectionHold(inv))
                  ? manualReminderDraft({ event: ev, rule, invoice: inv, customer: cust, org: so.org, connection }, failures.find((failure) => failure.invoiceId === inv.id), await getReminderRecoveryLink(so.org.id, inv.id))
                  : null;
                const eventVersions = versions.filter((version) => version.eventId === ev.id && version.invoiceId === inv.id);
                const selected = eventVersions.find((version) => version.id === copilotDraft);
                const draft = base && selected ? renderCopilotDraft(base, selected) : base;
                return (
                  <tr className="block border-b py-2 xl:table-row xl:py-0" key={ev.id} id={`reminder-${ev.id}`}>
                    <Td className="block break-words xl:table-cell">
                      {approval && (
                        <details className="mb-2 text-xs">
                          <summary className="cursor-pointer">{lang === "zh" ? "查看待批准的系统邮件" : "Review scheduled email"}</summary>
                          <p className="mt-2 break-words">{approval.from} → {approval.recipients.join(", ")}</p>
                          <p className="font-medium">{approval.draft.subject}</p>
                          <pre className="max-w-sm whitespace-pre-wrap break-words font-sans">{approval.draft.text}</pre>
                        </details>
                      )}
                      <span className="font-medium">{cust.name ?? "—"}</span>
                      <span className="block text-xs text-muted-foreground">{cust.email}</span>
                      <span className="mt-1 block text-sm xl:hidden">{formatMoney(inv.amountRemaining, inv.currency)}</span>
                    </Td>
                    <Td className="hidden text-muted-foreground xl:table-cell">{formatMoney(inv.amountRemaining, inv.currency)}</Td>
                    <Td className="block text-xs text-muted-foreground xl:table-cell">
                      {t("ap.ruleLabel", { category: t(`category.${rule.category}` as DictKey), offset: rule.offsetDays })}
                    </Td>
                    <Td className="hidden xl:table-cell"><Badge variant={TONE_BADGE[rule.tone] ?? "muted"}>{t(`tone.${rule.tone}` as DictKey)}</Badge></Td>
                    <Td className="hidden xl:table-cell">{t("ap.day", { days: over })}</Td>
                    <Td className="block xl:table-cell">
                      <Badge variant={ev.status === "awaiting_approval" ? "warning" : "info"}>
                        {ev.status === "manual_sent" ? lang === "zh" ? "已确认人工发送" : "Manual send confirmed" : t(`status.${ev.status}` as DictKey)}
                      </Badge>
                    </Td>
                    <Td className="block min-w-0 xl:table-cell">
                      {(eventVersions.length > 0 || (mayGenerate && base && base.action !== "manual_review")) && (
                        <details open={Boolean(selected)} className="mb-2 text-xs">
                          <summary className="cursor-pointer">{lang === "zh" ? "Copilot 草稿版本" : "Copilot draft versions"}</summary>
                          {mayGenerate && base && base.action !== "manual_review" && <form action={createCopilotDraftAction} className="my-2 flex flex-wrap gap-2">
                            <input type="hidden" name="eventId" value={ev.id} />
                            <input type="hidden" name="locale" value={lang} />
                            <select name="tone" aria-label={lang === "zh" ? "草稿语气" : "Draft tone"} defaultValue="friendly">
                              <option value="friendly">{lang === "zh" ? "友好" : "Friendly"}</option>
                              <option value="formal">{lang === "zh" ? "正式" : "Formal"}</option>
                              <option value="concise">{lang === "zh" ? "简洁" : "Concise"}</option>
                            </select>
                            <Button size="sm" variant="outline" type="submit">{lang === "zh" ? "生成草稿版本" : "Generate draft version"}</Button>
                          </form>}
                          {eventVersions.slice(0, 12).map((version) => <Link key={version.id} className="mr-3 underline"
                            href={`/dashboard/approvals?copilotDraft=${version.id}#reminder-${ev.id}`} aria-current={version.id === selected?.id ? "true" : undefined}>
                            {version.tone} · {version.source} · {version.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC
                          </Link>)}
                          {selected && !draft && <p role="status">{lang === "zh" ? "账款或审批事实已变更，请重新生成草稿。" : "Invoice or approval facts changed. Generate a fresh draft."}</p>}
                          {selected && <Link href={`/dashboard/approvals#reminder-${ev.id}`} className="ml-2 underline">
                            {lang === "zh" ? "查看标准草稿" : "View standard draft"}
                          </Link>}
                        </details>
                      )}
                      {draft && (
                        <details open={Boolean(selected)} className="mb-2 text-xs">
                          <summary className="cursor-pointer">{lang === "zh" ? "审核并复制提醒草稿" : "Review and copy reminder draft"}</summary>
                          <p className="mt-2 font-medium">{draft.subject}</p>
                          <CopyButton value={draft.subject} label={lang === "zh" ? "复制主题" : "Copy subject"} />
                          <CopyButton value={draft.text} label={lang === "zh" ? "复制正文" : "Copy body"} />
                          <textarea className="my-2 min-h-36 w-full rounded-md border border-input bg-background p-2 xl:min-w-56" aria-label={lang === "zh" ? "提醒草稿正文" : "Reminder draft body"} readOnly value={draft.text} />
                          <form action={confirmManualReminderAction} className="space-y-2">
                            <input type="hidden" name="eventId" value={ev.id} />
                            <input type="hidden" name="recipient" value={draft.recipient} />
                            <input type="hidden" name="fingerprint" value={draft.fingerprint} />
                            {selected && <input type="hidden" name="draftVersionId" value={selected.id} />}
                            <label className="flex items-start gap-2">
                              <input type="checkbox" name="sentExternally" required />
                              <span>{lang === "zh" ? `我已审核草稿，并通过自己的邮件客户端发送给 ${draft.recipient}。`
                                : `I reviewed the draft and sent it to ${draft.recipient} from my own email client.`}</span>
                            </label>
                            <Button variant="outline" size="sm" type="submit">{lang === "zh" ? "确认已发送" : "Confirm manual send"}</Button>
                          </form>
                        </details>
                      )}
                      {ev.status !== "manual_sent" && <div className="flex flex-wrap gap-2 xl:justify-end">
                        {!sendingPaused && <form action={approveEventAction}>
                          <input type="hidden" name="eventId" value={ev.id} />
                          <input type="hidden" name="reviewedHash" value={approval?.hash ?? ""} />
                          <Button variant="success" size="sm" type="submit" disabled={!approval}>{t("ap.approve")}</Button>
                        </form>}
                        <form action={holdEventAction}>
                          <input type="hidden" name="eventId" value={ev.id} />
                          <button type="submit" className="px-1 py-1 text-xs font-medium text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline">{t("ap.hold")}</button>
                        </form>
                        <form action={skipEventAction}>
                          <input type="hidden" name="eventId" value={ev.id} />
                          <button type="submit" className="px-1 py-1 text-xs font-medium text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline">{t("ap.skip")}</button>
                        </form>
                      </div>}
                    </Td>
                  </tr>
                );
              }))}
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




