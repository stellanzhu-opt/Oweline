import { NextResponse } from "next/server";
import { eq, inArray } from "drizzle-orm";
import { db, getReadyDb } from "@/db";
import {
  auditReports,
  callOutcomes,
  customers,
  copilotDraftVersions,
  dunningEvents,
  dunningRules,
  emailOutbox,
  emailDeliveries,
  externalPayments,
  invoices,
  mailboxConnections,
  notificationChannels,
  orgs,
  paymentFacts,
  paymentLedgerCoverage,
  paymentFailures,
  plansBilling,
  receivableAlerts,
  receivableAlertDeliveries,
  receivableCaseEvents,
  receivableCases,
  receivableReviews,
  receivablesProductEvents,
  receivableTasks,
  recoveryAttributions,
  recoveryLinks,
  stripeConnections,
  suppressionList,
  trialLedger,
} from "@/db/schema";
import { getCurrentUser, hasRecentStepUp } from "@/lib/security/authz";
import { recordSecurityEvent } from "@/lib/security/events";
import { exportStripeConnection } from "@/lib/security/account-export";

export const dynamic = "force-dynamic";

export async function GET() {
  await getReadyDb();
  const current = await getCurrentUser();
  if (!current) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!current.user.emailVerifiedAt) return NextResponse.json({ error: "email_unverified" }, { status: 403 });
  if (!hasRecentStepUp(current)) return NextResponse.json({ error: "step_up_required" }, { status: 403 });

  const [org] = await db.select().from(orgs).where(eq(orgs.ownerUserId, current.user.id)).limit(1);
  if (!org) return NextResponse.json({ error: "organization_missing" }, { status: 404 });
  const connections = await db.select().from(stripeConnections).where(eq(stripeConnections.orgId, org.id));
  const connectionIds = connections.map((connection) => connection.id);
  const customerRows = connectionIds.length
    ? await db.select().from(customers).where(inArray(customers.connectionId, connectionIds))
    : [];
  const invoiceRows = connectionIds.length
    ? await db.select().from(invoices).where(inArray(invoices.connectionId, connectionIds))
    : [];
  const invoiceIds = invoiceRows.map((invoice) => invoice.id);
  const [failureRows, outcomeRows, ruleRows, billingRows, outboxRows, suppressionRows, channelRows, auditRows, ledgerRows] = await Promise.all([
    connectionIds.length ? db.select().from(paymentFailures).where(inArray(paymentFailures.connectionId, connectionIds)) : [],
    invoiceIds.length ? db.select().from(callOutcomes).where(inArray(callOutcomes.invoiceId, invoiceIds)) : [],
    db.select().from(dunningRules).where(eq(dunningRules.orgId, org.id)),
    db.select({
      plan: plansBilling.plan,
      status: plansBilling.status,
      currentPeriodEnd: plansBilling.currentPeriodEnd,
      trialEndsAt: plansBilling.trialEndsAt,
      cancelAtPeriodEnd: plansBilling.cancelAtPeriodEnd,
      pastDueSince: plansBilling.pastDueSince,
    }).from(plansBilling).where(eq(plansBilling.userId, current.user.id)),
    db.select().from(emailOutbox).where(eq(emailOutbox.orgId, org.id)),
    db.select().from(suppressionList).where(eq(suppressionList.orgId, org.id)),
    db.select().from(notificationChannels).where(eq(notificationChannels.orgId, org.id)),
    db.select().from(auditReports).where(eq(auditReports.orgId, org.id)),
    db.select().from(trialLedger).where(eq(trialLedger.userId, current.user.id)),
  ]);
  const mailboxRows = await db.select({
    id: mailboxConnections.id,
    provider: mailboxConnections.provider,
    primaryEmail: mailboxConnections.primaryEmail,
    grantedScopes: mailboxConnections.grantedScopes,
    status: mailboxConnections.status,
    fromValidatedAt: mailboxConnections.fromValidatedAt,
    lastAuthenticatedAt: mailboxConnections.lastAuthenticatedAt,
    lastRefreshedAt: mailboxConnections.lastRefreshedAt,
    revokedAt: mailboxConnections.revokedAt,
    createdAt: mailboxConnections.createdAt,
  }).from(mailboxConnections).where(eq(mailboxConnections.orgId, org.id));
  const eventRows = await db
    .select({ event: dunningEvents })
    .from(dunningEvents)
    .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
    .where(eq(dunningRules.orgId, org.id));
  const [cases, caseEvents, tasks, reviews, external, facts, attribution, alerts, alertDeliveries, drafts, productEvents, deliveries, coverage, links] = await Promise.all([
    db.select().from(receivableCases).where(eq(receivableCases.orgId, org.id)),
    db.select().from(receivableCaseEvents).where(eq(receivableCaseEvents.orgId, org.id)),
    db.select().from(receivableTasks).where(eq(receivableTasks.orgId, org.id)),
    db.select().from(receivableReviews).where(eq(receivableReviews.orgId, org.id)),
    db.select().from(externalPayments).where(eq(externalPayments.orgId, org.id)),
    db.select().from(paymentFacts).where(eq(paymentFacts.orgId, org.id)),
    db.select({ record: recoveryAttributions }).from(recoveryAttributions)
      .innerJoin(paymentFacts, eq(paymentFacts.id, recoveryAttributions.paymentFactId)).where(eq(paymentFacts.orgId, org.id)),
    db.select().from(receivableAlerts).where(eq(receivableAlerts.orgId, org.id)),
    db.select({
      id: receivableAlertDeliveries.id, alertId: receivableAlertDeliveries.alertId,
      channelId: receivableAlertDeliveries.channelId, status: receivableAlertDeliveries.status,
      attempts: receivableAlertDeliveries.attempts, sentAt: receivableAlertDeliveries.sentAt,
    }).from(receivableAlertDeliveries)
      .innerJoin(receivableAlerts, eq(receivableAlerts.id, receivableAlertDeliveries.alertId)).where(eq(receivableAlerts.orgId, org.id)),
    db.select().from(copilotDraftVersions).where(eq(copilotDraftVersions.orgId, org.id)),
    db.select({ event: receivablesProductEvents.event, createdAt: receivablesProductEvents.createdAt })
      .from(receivablesProductEvents).where(eq(receivablesProductEvents.orgId, org.id)),
    db.select().from(emailDeliveries).where(eq(emailDeliveries.orgId, org.id)),
    db.select({
      connectionId: paymentLedgerCoverage.connectionId, lastCompleteAt: paymentLedgerCoverage.lastCompleteAt,
      coveredThrough: paymentLedgerCoverage.coveredThrough, failureCode: paymentLedgerCoverage.failureCode,
    }).from(paymentLedgerCoverage).where(eq(paymentLedgerCoverage.orgId, org.id)),
    db.select({
      connectionId: recoveryLinks.connectionId, kind: recoveryLinks.kind,
      url: recoveryLinks.url, verifiedAt: recoveryLinks.verifiedAt,
    }).from(recoveryLinks).innerJoin(stripeConnections, eq(stripeConnections.id, recoveryLinks.connectionId))
      .where(eq(stripeConnections.orgId, org.id)),
  ]);

  const payload = {
    exportedAt: new Date().toISOString(),
    account: {
      id: current.user.id,
      email: current.user.email,
      name: current.user.name,
      emailVerifiedAt: current.user.emailVerifiedAt,
      mfaEnabled: current.user.mfaEnabled,
      createdAt: current.user.createdAt,
    },
    organization: {
      id: org.id,
      name: org.name,
      brandName: org.brandName,
      replyToEmail: org.replyToEmail,
      timezone: org.timezone,
      receivableAlertPreferences: org.receivableAlertPreferences,
      createdAt: org.createdAt,
    },
    connections: connections.map(exportStripeConnection),
    customers: customerRows,
    invoices: invoiceRows,
    paymentFailures: failureRows,
    callOutcomes: outcomeRows,
    dunningRules: ruleRows,
    dunningEvents: eventRows.map((row) => row.event),
    emailOutbox: outboxRows,
    suppressionList: suppressionRows,
    notificationChannels: channelRows,
    auditReports: auditRows,
    billing: billingRows,
    trialLedger: ledgerRows.map(({ id, userId, orgId, emailNormalized, createdAt }) => ({ id, userId, orgId, emailNormalized, createdAt })),
    mailboxConnections: mailboxRows,
    receivableCases: cases, receivableCaseEvents: caseEvents, receivableTasks: tasks, receivableReviews: reviews,
    externalPayments: external, paymentFacts: facts, recoveryAttributions: attribution.map(({ record }) => record),
    receivableAlerts: alerts, receivableAlertDeliveries: alertDeliveries, copilotDraftVersions: drafts,
    receivablesProductEvents: productEvents, emailDeliveries: deliveries,
    paymentLedgerCoverage: coverage, recoveryLinks: links,
  };

  await recordSecurityEvent({ type: "email.exported", userId: current.user.id, orgId: org.id, metadata: { format: "account-json" } });
  return new NextResponse(JSON.stringify(payload, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="oweline-account-${new Date().toISOString().slice(0, 10)}.json"`,
      "cache-control": "private, no-store, max-age=0",
      "x-content-type-options": "nosniff",
    },
  });
}
