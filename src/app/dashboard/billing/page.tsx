import { redirect } from "next/navigation";
import Link from "next/link";
import { getReadyDb, db } from "@/db";
import {
  billingTransactions,
  emailReplyAddresses,
  emailSenderDomains,
  emailSendingBudgets,
  mailboxConnections,
  plansBilling,
  stripeConnections,
} from "@/db/schema";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  cancelScheduledChangeAction,
  cancelSubscriptionAction,
  recheckoutScheduledPlanAction,
  requestRefundAction,
  shareRecoveryReportAction,
  subscribeAction,
} from "@/app/actions";
import { getStripeMode } from "@/lib/stripe/provider";
import { getUserTier, trialDaysLeft } from "@/lib/plans/plan";
import { PAID_TIER_IDS, TIERS } from "@/lib/plans/gating";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import { getLang, createT, type DictKey } from "@/i18n";
import { getCurrentUser } from "@/lib/security/authz";
import { cookies } from "next/headers";
import { verifyToken } from "@/lib/crypto";
import { CATALOG, CYCLES, isCycle, isTier, savings, type Cycle, type Tier } from "@/lib/billing/catalog";
import { planChangeDecision } from "@/lib/billing/lifecycle";
import { buildUpgradeQuote } from "@/lib/billing/quotes";
import { catalogEntryFromProductId } from "@/lib/billing/creem";
import { listChangeRequests, getOpenChangeRequest } from "@/lib/billing/change-requests";
import { listDowngradeImpact } from "@/lib/billing/resource-locks";
import { getRefundEligibility } from "@/lib/billing/refund";
import { allowedChangeDirections } from "@/lib/billing/change-permissions";
import { subscriptionCancellable } from "@/lib/billing/cancellation";
import { checkoutAllowedForUser } from "@/lib/ops-switches";
import { sendingBudgetLimits } from "@/lib/email/sending-budget";
import { quotaState } from "@/lib/plans/quota";
import { getOrgUsage } from "@/lib/plans/entitlements";
import { getOrgConnectionIds, getSessionOrg } from "@/lib/org";
import { invoices } from "@/db/schema";
import { cn } from "@/lib/utils";
import { isProtectedAdminPlan } from "@/lib/plans/access-policy";
import { UpgradeGate } from "@/components/upgrade-gate";
import { PlanChangePanel, type ImpactItem, type PlanTargetOption } from "@/components/billing/plan-change-panel";
import { PlanRulesDialog } from "@/components/billing/plan-rules-dialog";

export const dynamic = "force-dynamic";

const TIER_FEATURES: Record<"starter" | "growth" | "scale", DictKey[]> = {
  starter: ["bl.f1a", "bl.f1b", "bl.fRules8", "bl.fRecipients3", "bl.fDelegation", "bl.fNotifications", "bl.f2d"],
  growth: ["bl.fConditions", "bl.fDomain1", "bl.fMailbox1", "bl.fReply3", "bl.fSmtpInvite", "bl.fConnections3", "bl.fRecipients10", "bl.fSlack", "bl.fReportExport", "bl.fOnboarding"],
  scale: ["bl.fDomain3", "bl.fMailbox3", "bl.fReply10", "bl.fSmtpInvite", "bl.fByoContract", "bl.fConnections10", "bl.fRecipients20", "bl.fScaleReview", "bl.fScaleDpa"],
};

const ERROR_KEYS: Record<string, DictKey> = {
  readonly: "bl.errorReadonly",
  entitlement: "bl.errorEntitlement",
  existing_subscription: "bl.errorExistingSubscription",
  missing_price_env: "bl.errorPrice",
  checkout_in_progress: "bl.errorCheckoutInProgress",
  checkout_failed: "bl.errorCheckoutFailed",
  product_mismatch: "bl.errorProductMismatch",
  invalid_selection: "bl.errorInvalidSelection",
  no_subscription: "bl.errorNoSubscription",
  unknown_subscription: "bl.errorUnknownSubscription",
  same_plan: "bl.errorSamePlan",
  change_failed: "bl.errorChangeFailed",
  admin_plan_protected: "bl.errorAdminPlanProtected",
  checkout_disabled: "bl.errorCheckoutDisabled",
  stale_snapshot: "bl.errorStaleSnapshot",
  change_in_progress: "bl.errorChangeInProgress",
  feature_disabled: "bl.errorFeatureDisabled",
  refund_not_eligible: "bl.errorRefundNotEligible",
  not_cancelable: "bl.errorNotCancelable",
  no_period_end: "bl.errorNoPeriodEnd",
  not_found: "bl.errorNotFound",
};

const REQUEST_STATUS_LABEL: Record<string, DictKey> = {
  draft: "bl.statusScheduled",
  confirmed: "bl.statusScheduled",
  awaiting_payment: "bl.statusAwaitingPayment",
  scheduled: "bl.statusScheduled",
  provider_prepared: "bl.statusScheduled",
  awaiting_recheckout: "bl.statusAwaitingRecheckout",
  applying: "bl.statusScheduled",
  applied: "bl.statusApplied",
  canceled: "bl.statusCanceled",
  failed: "bl.statusFailed",
  unknown: "bl.statusFailed",
  needs_support: "bl.statusFailed",
};

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ success?: string; changed?: string; canceled?: string; subscription_canceled?: string; error?: string; cycle?: string; refund_requested?: string }> }) {
  await getReadyDb();
  const sp = await searchParams;
  const lang = await getLang();
  const t = createT(lang);
  const currentUser = await getCurrentUser();
  if (!currentUser) redirect("/login");
  const adminPlanProtected = isProtectedAdminPlan(currentUser.user.role);
  const userId = currentUser.user.id;
  const [current] = await db.select().from(plansBilling).where(eq(plansBilling.userId, userId)).limit(1);
  const tier = await getUserTier(userId);
  const mode = getStripeMode();
  const session = await getSessionOrg();
  const orgId = session?.org.id ?? null;
  const usage = orgId ? await getOrgUsage(orgId) : { monthlyInvoiceVolumeUsd: 0, invoiceCapUsd: 0 };
  const quota = quotaState({
    usageUsd: usage.monthlyInvoiceVolumeUsd,
    capUsd: usage.invoiceCapUsd,
    exceededSince: session?.org.quotaExceededSince ?? null,
  });
  const connIds = orgId ? await getOrgConnectionIds(orgId) : [];
  const [heldRow] = connIds.length
    ? await db
        .select({ count: sql<number>`count(*)::int` })
        .from(invoices)
        .where(and(sql`${invoices.connectionId} in ${connIds}`, sql`${invoices.dunningHeldAt} is not null`))
    : [{ count: 0 }];
  const refund = await getRefundEligibility(userId, {
    plan: current?.plan ?? null,
    billingCycle: current?.billingCycle ?? null,
    status: current?.status ?? null,
    firstTermRefundUsedAt: current?.firstTermRefundUsedAt ?? null,
  });

  const requests = await listChangeRequests(userId, 12);
  const openRequest = await getOpenChangeRequest(userId);
  const transactions = await db
    .select()
    .from(billingTransactions)
    .where(eq(billingTransactions.userId, userId))
    .orderBy(desc(billingTransactions.createdAt))
    .limit(20);

  // Resource counts and the email allowance for the current window.
  const resourceCounts = orgId
    ? await (async () => {
          const [connections] = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(stripeConnections)
            .where(and(eq(stripeConnections.orgId, orgId), eq(stripeConnections.status, "active")));
          const [domains] = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(emailSenderDomains)
            .where(eq(emailSenderDomains.orgId, orgId));
          const [mailboxes] = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(mailboxConnections)
            .where(eq(mailboxConnections.orgId, orgId));
          const [replies] = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(emailReplyAddresses)
            .where(eq(emailReplyAddresses.orgId, orgId));
          return {
            connections: connections?.count ?? 0,
            domains: domains?.count ?? 0,
            mailboxes: mailboxes?.count ?? 0,
            replies: replies?.count ?? 0,
          };
        })()
    : { connections: 0, domains: 0, mailboxes: 0, replies: 0 };
  const budgetRow = orgId
    ? (await db.select().from(emailSendingBudgets).where(eq(emailSendingBudgets.orgId, orgId)).limit(1))[0]
    : undefined;

  // Signed signup intent: only used to pre-select, never to price or authorize.
  const intentRaw = (await cookies()).get("cr_billing_intent")?.value;
  const intent = intentRaw ? verifyToken<{ plan?: unknown; cycle?: unknown }>(intentRaw) : null;
  const intentCycle = intent && isCycle(intent.cycle) ? intent.cycle : null;

  const currentEntry = catalogEntryFromProductId(current?.stripePriceId ?? null);
  const currentTier: Tier | null = currentEntry?.tier ?? (isTier(current?.plan ?? "") ? (current?.plan as Tier) : null);
  const currentCycle: Cycle | null = currentEntry?.cycle ?? (isCycle(current?.billingCycle ?? "") ? (current?.billingCycle as Cycle) : null);

  const selectedCycle: Cycle = isCycle(sp.cycle)
    ? sp.cycle
    : currentCycle ?? intentCycle ?? "quarter";
  const usd = new Intl.NumberFormat(lang === "zh" ? "zh-CN" : "en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  });
  // Billed totals read better without cents: "$321", not "$321.00".
  const usdWhole = new Intl.NumberFormat(lang === "zh" ? "zh-CN" : "en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });

  // Build the change targets. A trial account has no subscription yet, so the
  // first purchase is a checkout rather than a change.
  const targets: PlanTargetOption[] = [];
  for (const tierId of PAID_TIER_IDS) {
    if (tierId === "scale") continue;
    for (const cycle of CYCLES) {
      const quote = currentTier && currentCycle && currentCycle === cycle
        ? buildUpgradeQuote({
            from: { tier: currentTier, cycle: currentCycle },
            to: { tier: tierId, cycle },
            periodStart: current?.currentPeriodStart ?? null,
            periodEnd: current?.currentPeriodEnd ?? null,
            now: new Date(),
          })
        : null;
      const decision = currentTier && currentCycle
        ? planChangeDecision({ tier: currentTier, cycle: currentCycle }, { tier: tierId, cycle })
        : { direction: "upgrade" as const, effectiveAt: "immediate_after_payment" as const };
      targets.push({
        tier: tierId,
        cycle,
        totalCents: CATALOG[tierId][cycle],
        perMonthCents: CATALOG[tierId][cycle] / ({ month: 1, quarter: 3, year: 12 }[cycle]),
        direction: decision.direction,
        effect: decision.effectiveAt,
        quote: quote
          ? {
              creditCents: quote.creditCents,
              chargeCents: quote.chargeCents,
              netCents: quote.netCents,
              remainingDays: quote.remainingDays,
              totalDays: quote.totalDays,
            }
          : null,
        nextTermCents: CATALOG[tierId][cycle],
      });
    }
  }

  // Resources that a downgrade would touch, per target tier.
  const impactByTier: Record<string, ImpactItem[]> = {};
  if (orgId) {
    for (const tierId of ["starter", "growth"] as const) {
      const impact = await listDowngradeImpact({ orgId, tier: TIERS[tierId] });
      impactByTier[tierId] = impact.map((item) => ({
        resourceType: item.resourceType,
        resourceId: item.resourceId,
        label: item.label,
        withinPlan: item.withinPlan,
      }));
    }
  }

  const errorKey = sp.error ? ERROR_KEYS[sp.error] : undefined;
  const pendingChange = current?.pendingTier && current?.pendingCycle && current?.pendingEffectiveAt
    ? {
        tier: current.pendingTier,
        cycle: current.pendingCycle,
        effectiveAt: current.pendingEffectiveAt,
        requestId: current.pendingRequestId,
      }
    : null;
  const periodEndIso = current?.currentPeriodEnd ? current.currentPeriodEnd.toISOString() : null;
  const canChange = !adminPlanProtected && currentTier !== null && currentCycle !== null;
  const checkoutAllowed = checkoutAllowedForUser({
    id: currentUser.user.id,
    role: currentUser.user.role,
  });
  const enabledDirections = allowedChangeDirections(userId);
  const pendingAmount = pendingChange && isTier(pendingChange.tier) && isCycle(pendingChange.cycle)
    ? CATALOG[pendingChange.tier][pendingChange.cycle] / 100
    : 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("bl.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("bl.sub")}</p>
      </div>

      {adminPlanProtected && (
        <div className="rounded-xl border border-success/25 bg-success/10 px-4 py-3 text-sm text-success">
          {lang === "zh"
            ? "管理员套餐处于平台保护状态：保持 Scale 最高权益，不参与自助购买、续费或降级。"
            : "The administrator plan is protected by the platform: Scale entitlements remain fixed and cannot be purchased, renewed or downgraded."}
        </div>
      )}

      {errorKey && (
        <div className="rounded-lg border border-warning/25 bg-warning/10 p-4 text-sm text-warning">{t(errorKey)}</div>
      )}
      {!checkoutAllowed && !adminPlanProtected && (
        <div className="rounded-lg border border-primary/25 bg-primary/5 p-4 text-sm">
          <p>{t("bl.checkoutReviewNotice")}</p>
          <a className="mt-2 inline-flex min-h-11 items-center font-medium text-primary underline" href="mailto:support@oweline.com">
            {lang === "zh" ? "联系团队了解订阅" : "Contact us about subscriptions"}
          </a>
        </div>
      )}
      {sp.success === "1" && (
        <div className="rounded-lg border border-success/25 bg-success/10 p-4 text-sm text-success">{t("bl.success")}</div>
      )}
      {sp.changed === "1" && (
        <div className="rounded-lg border border-success/25 bg-success/10 p-4 text-sm text-success">{t("bl.changed")}</div>
      )}
      {sp.refund_requested === "1" && (
        <div className="rounded-lg border border-success/25 bg-success/10 p-4 text-sm text-success">
          {t("bl.refundRequested")}
        </div>
      )}
      {sp.canceled === "1" && (
        <div className="rounded-lg border border-border bg-muted p-4 text-sm text-muted-foreground">
          {t("bl.canceled")}
        </div>
      )}
      {sp.subscription_canceled === "1" && (
        <div className="rounded-lg border border-success/25 bg-success/10 p-4 text-sm text-success">
          {t("bl.cancelSubscriptionSuccess")}
        </div>
      )}

      {pendingChange ? (
        <Card className="border-primary/30 bg-primary/5">
          <CardHeader>
            <CardTitle className="text-base">{t("bl.scheduledTitle")}</CardTitle>
            <CardDescription>
              {t("bl.scheduledFromTo", {
                from: `${currentTier ?? "—"} · ${t(`bl.cycle.${currentCycle ?? "month"}` as DictKey)}`,
                to: `${pendingChange.tier} · ${t(`bl.cycle.${pendingChange.cycle}` as DictKey)}`,
              })}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p className="text-muted-foreground">
              {t("bl.scheduledEffective", {
                date: pendingChange.effectiveAt.toLocaleDateString(lang === "zh" ? "zh-CN" : "en-US", {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                  timeZone: "UTC",
                }),
              })}
            </p>
            <p className="text-muted-foreground">
              {t("bl.scheduledPrice", {
                date: pendingChange.effectiveAt.toLocaleDateString(lang === "zh" ? "zh-CN" : "en-US", {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                  timeZone: "UTC",
                }),
                amount: usd.format(pendingAmount),
              })}
            </p>
            <p className="text-muted-foreground">{t("bl.scheduledNoChargeToday")}</p>
            <p className="text-warning">{t("bl.scheduledRepayNotice", { date: pendingChange.effectiveAt.toISOString().slice(0, 10) })}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              {pendingChange.effectiveAt.getTime() <= Date.now() ? (
                <form action={recheckoutScheduledPlanAction}>
                  <input type="hidden" name="tier" value={pendingChange.tier} />
                  <input type="hidden" name="cycle" value={pendingChange.cycle} />
                  <Button type="submit">{t("bl.statusAwaitingRecheckout")}</Button>
                </form>
              ) : null}
              {pendingChange.requestId && openRequest && openRequest.id === pendingChange.requestId ? (
                <form action={cancelScheduledChangeAction}>
                  <input type="hidden" name="requestId" value={pendingChange.requestId} />
                  <Button type="submit" variant="outline">{t("bl.cancelScheduled")}</Button>
                </form>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>{t("bl.currentSubTitle")}</CardTitle>
              <CardDescription>
                {tier.id === "read_only"
                  ? t("bl.errorReadonly")
                  : current?.plan && !["free", "trial", "read_only"].includes(current.plan)
                    ? current.cancelAtPeriodEnd
                      ? t("bl.currentOnCancel", { plan: current.plan, date: current.currentPeriodEnd ? new Date(current.currentPeriodEnd).toLocaleDateString() : "—" })
                      : t("bl.currentOn", { plan: current.plan, date: current.currentPeriodEnd ? new Date(current.currentPeriodEnd).toLocaleDateString() : "—" })
                    : current?.plan === "trial"
                      ? t("dash.trialBanner", { days: trialDaysLeft(current.trialEndsAt) ?? 0 })
                      : t("bl.currentNone")}
              </CardDescription>
            </div>
            <PlanRulesDialog lang={lang} />
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-border p-3">
              <dt className="text-xs text-muted-foreground">{t("bl.currentCycle")}</dt>
              <dd className="mt-1 text-sm font-medium">
                {currentCycle ? t(`bl.cycle.${currentCycle}` as DictKey) : "—"}
              </dd>
            </div>
            <div className="rounded-lg border border-border p-3">
              <dt className="text-xs text-muted-foreground">{t("bl.periodEnds")}</dt>
              <dd className="mt-1 text-sm font-medium">
                {current?.currentPeriodEnd
                  ? current.currentPeriodEnd.toLocaleDateString(lang === "zh" ? "zh-CN" : "en-US", { timeZone: "UTC" })
                  : "—"}
              </dd>
            </div>
            <div className="rounded-lg border border-border p-3">
              <dt className="text-xs text-muted-foreground">{t("bl.nextCharge")}</dt>
              <dd className="mt-1 text-sm font-medium">
                {current?.nextChargeAt
                  ? current.nextChargeAt.toLocaleDateString(lang === "zh" ? "zh-CN" : "en-US", { timeZone: "UTC" })
                  : "—"}
              </dd>
            </div>
            <div className="rounded-lg border border-border p-3">
              <dt className="text-xs text-muted-foreground">{t("bl.entitlementSource")}</dt>
              <dd className="mt-1 text-sm font-medium">
                {adminPlanProtected
                  ? t("bl.sourceAdmin")
                  : current?.billingSource === "contract"
                    ? t("bl.sourceContract")
                    : tier.id === "trial"
                      ? t("bl.sourceTrial")
                      : t("bl.sourcePaid")}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={current?.cancelAtPeriodEnd || current?.status === "past_due" ? "warning" : current?.status === "active" ? "success" : "muted"}>
              {current?.cancelAtPeriodEnd
                ? t("bl.statusScheduledCancel")
                : current?.status === "active"
                  ? t("bl.statusActive")
                  : current?.status === "past_due"
                    ? t("bl.statusGrace", { days: 7 })
                    : t("bl.statusPaused")}
            </Badge>
            {current?.stripeSubscriptionId && current?.billingSource !== "creem" && mode === "live" && (
              <form action="/api/stripe/portal" method="post">
                <Button type="submit" variant="outline" size="sm">{t("bl.managePortal")}</Button>
              </form>
            )}
            {subscriptionCancellable(current) && (
              <form action={cancelSubscriptionAction}>
                <Button type="submit" variant="outline" size="sm">{t("bl.cancelSubscription")}</Button>
              </form>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("bl.usageResourcesTitle")}</CardTitle>
          <CardDescription>{t("bl.usageTitle")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            {t("bl.usageOf", {
              used: usd.format(usage.monthlyInvoiceVolumeUsd),
              cap: Number.isFinite(usage.invoiceCapUsd) ? usd.format(usage.invoiceCapUsd) : "∞",
            })}
          </p>
          <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={cn(
                "h-full rounded-full transition-all",
                quota.state === "exceeded" ? "bg-destructive" : quota.state === "grace" || quota.state === "warning" ? "bg-warning" : "bg-primary",
              )}
              style={{ width: `${Math.min(100, Math.max(0, quota.usageRatio * 100))}%` }}
            />
          </div>
          <p className={cn(
            "text-xs",
            quota.state === "exceeded" ? "text-destructive" : quota.state === "grace" || quota.state === "warning" ? "text-warning" : "text-muted-foreground",
          )}>
            {quota.state === "ok" && t("bl.usageOk")}
            {quota.state === "warning" && t("bl.usageWarning")}
            {quota.state === "grace" && t("bl.usageGrace", { days: quota.daysLeftInGrace ?? 0 })}
            {quota.state === "exceeded" && t("bl.usageExceeded")}
          </p>
          {(heldRow?.count ?? 0) > 0 && (
            <p className="text-xs font-medium text-destructive">{t("bl.heldInvoices", { count: heldRow.count })}</p>
          )}

          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-border p-3">
              <dt className="text-xs text-muted-foreground">{t("bl.emailQuota")}</dt>
              <dd className="mt-1 text-sm font-medium">
                {t("bl.emailQuotaUsed", {
                  used: budgetRow?.monthlyUsed ?? 0,
                  limit: budgetRow?.grantedMonthly ?? sendingBudgetLimits(tier.id as "starter" | "growth" | "scale" | "trial" | "read_only")?.monthly ?? 0,
                })}
              </dd>
            </div>
            <div className="rounded-lg border border-border p-3">
              <dt className="text-xs text-muted-foreground">{t("bl.resourceConnections")}</dt>
              <dd className="mt-1 text-sm font-medium">
                {t("bl.resourceCount", { used: resourceCounts?.connections ?? 0, limit: tier.maxStripeConnections })}
              </dd>
            </div>
            <div className="rounded-lg border border-border p-3">
              <dt className="text-xs text-muted-foreground">{t("bl.resourceDomains")}</dt>
              <dd className="mt-1 text-sm font-medium">
                {t("bl.resourceCount", { used: resourceCounts?.domains ?? 0, limit: tier.maxSendingDomains })}
              </dd>
            </div>
            <div className="rounded-lg border border-border p-3">
              <dt className="text-xs text-muted-foreground">{t("bl.resourceMailboxes")}</dt>
              <dd className="mt-1 text-sm font-medium">
                {t("bl.resourceCount", { used: resourceCounts?.mailboxes ?? 0, limit: tier.maxMailboxConnections })}
              </dd>
            </div>
          </dl>

          {tier.reportExport ? (
            <form action={shareRecoveryReportAction}>
              <Button type="submit" variant="outline" size="sm">{t("bl.shareReport")}</Button>
            </form>
          ) : (
            <UpgradeGate
              lang={lang}
              currentPlan={tier.label}
              requiredPlan="Growth"
              featureName={lang === "zh" ? "报告分享与导出" : "Report sharing and export"}
              description={lang === "zh"
                ? "把回款健康报告生成只读分享链接，供财务、管理层或外部顾问查看。"
                : "Generate a read-only recovery report link for finance, leadership or external advisers."}
              highlights={lang === "zh"
                ? ["只读分享链接", "账龄与回款摘要", "可随时撤销"]
                : ["Read-only share link", "Aging and recovery summary", "Revocable at any time"]}
              compact
            />
          )}
        </CardContent>
      </Card>

      <PlanChangePanel
        lang={lang}
        currentTier={currentTier}
        currentCycle={currentCycle}
        selectedCycle={selectedCycle}
        periodEndIso={periodEndIso}
        snapshotVersion={current?.rowVersion ?? 1}
        targets={targets}
        impactByTier={impactByTier}
        canChange={canChange}
        enabledDirections={enabledDirections}
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("bl.historyTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {requests.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("bl.historyEmpty")}</p>
          ) : (
            <ul className="space-y-2">
              {requests.map((request) => (
                <li key={request.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="font-medium capitalize">{request.kind.replace("_", " ")}</span>
                    {request.fromTier && request.toTier ? (
                      <span className="ml-2 text-muted-foreground">
                        {request.fromTier} {request.fromCycle} → {request.toTier} {request.toCycle}
                      </span>
                    ) : null}
                  </span>
                  <Badge variant={request.status === "applied" ? "success" : request.status === "failed" ? "danger" : "muted"}>
                    {t(REQUEST_STATUS_LABEL[request.status] ?? "bl.statusScheduled")}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle className="text-base">{t("bl.transactionsTitle")}</CardTitle>
            {refund.eligible ? (
              <form action={requestRefundAction}>
                <Button type="submit" variant="outline" size="sm">{t("bl.refundRequest")}</Button>
              </form>
            ) : null}
          </div>
          <CardDescription>{t("bl.refundViaCreem")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {transactions.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("bl.transactionsEmpty")}</p>
          ) : (
            <ul className="space-y-2">
              {transactions.map((transaction) => (
                <li key={transaction.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="font-medium capitalize">{transaction.type}</span>
                    <span className="ml-2 text-xs text-muted-foreground">
                      {transaction.createdAt.toLocaleDateString(lang === "zh" ? "zh-CN" : "en-US", { timeZone: "UTC" })}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="font-medium">{usd.format(transaction.paidCents / 100)}</span>
                    <Badge variant={transaction.status === "refunded" ? "warning" : "muted"}>{transaction.status}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {current?.stripeSubscriptionId && current?.billingSource !== "creem" && mode === "live" ? (
            <form action="/api/stripe/portal" method="post">
              <Button type="submit" variant="outline" size="sm">{t("bl.managePortal")}</Button>
            </form>
          ) : null}
          <p className="text-xs text-muted-foreground">
            <Link href="/refund" className="underline underline-offset-2 hover:text-foreground">
              {lang === "zh" ? "查看退款与取消政策" : "View the Refund & Cancellation Policy"}
            </Link>
          </p>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        {PAID_TIER_IDS.map((id) => {
          const plan = TIERS[id];
          const salesLed = id === "scale";
          const isCurrent = adminPlanProtected
            ? id === "scale"
            : currentTier === id && currentCycle === selectedCycle;
          const highlight = adminPlanProtected ? id === "scale" : isCurrent || (id === "growth" && (!current || tier.id === "trial"));
          const quote = salesLed ? null : savings(id, selectedCycle);
          return (
            <Card key={id} className={highlight ? "border-primary/40 shadow-md ring-2 ring-primary/15" : ""}>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="capitalize">{id}</CardTitle>
                  {isCurrent ? <Badge>{t("bl.current")}</Badge>
                    : id === "growth" ? <Badge variant="info">{t("bl.recommended")}</Badge>
                    : null}
                </div>
                <p className="text-2xl font-bold">
                  {salesLed || !quote ? t("bl.contactSales") : `${usd.format(quote.perMonthCents / 100)}${t("bl.perMonth")}`}
                </p>
                {!salesLed && selectedCycle !== "month" && quote && (
                  <p className="text-xs text-muted-foreground">
                    {selectedCycle === "quarter"
                      ? t("bl.billedQuarterly", { amount: usdWhole.format((quote.perMonthCents * 3) / 100) })
                      : t("bl.billedAnnually", { amount: usdWhole.format((quote.perMonthCents * 12) / 100) })}
                  </p>
                )}
                <p className="text-xs font-semibold text-primary">
                  {Number.isFinite(plan.invoiceCapUsd)
                    ? `${t("bl.capLabel")} $${Math.round(plan.invoiceCapUsd / 1000)}k`
                    : t("bl.customVolume")}
                </p>
                <CardDescription>{t((`bl.${id}Blurb`) as DictKey)}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <ul className="space-y-1.5 text-sm text-muted-foreground">
                  {TIER_FEATURES[id].map((f) => (
                    <li key={f} className="flex gap-2">
                      <span className="text-primary">✓</span>
                      <span>{t(f)}</span>
                    </li>
                  ))}
                </ul>
                {adminPlanProtected ? (
                  <Badge variant="success" className="w-fit">{lang === "zh" ? "管理员保护" : "Admin protected"}</Badge>
                ) : salesLed ? (
                  <a href="mailto:support@oweline.com?subject=Oweline%20Scale" className="block">
                    <Button type="button" className="w-full" variant="outline">{t("bl.contactSalesButton")}</Button>
                  </a>
                ) : (
                  <form action={subscribeAction}>
                    <input type="hidden" name="tier" value={id} />
                    <input type="hidden" name="cycle" value={selectedCycle} />
                    <Button type="submit" className="w-full" variant={isCurrent ? "outline" : "default"} disabled={isCurrent || !checkoutAllowed}>
                      {!checkoutAllowed
                        ? t("bl.billingOpeningSoon")
                        : isCurrent
                        ? t("bl.active")
                        : currentTier
                          ? t("bl.switchPlan")
                          : mode === "live" ? t("bl.subscribeLive") : t("bl.subscribeMock")}
                    </Button>
                  </form>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
