import {
  pgTable,
  pgEnum,
  uuid,
  text,
  integer,
  boolean,
  jsonb,
  timestamp,
  index,
  uniqueIndex,
  primaryKey,
  foreignKey,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { DunningInstruction } from "@/lib/email/templates";

export const recoveryLinks = pgTable("recovery_links", {
  connectionId: uuid("connection_id").notNull().references(() => stripeConnections.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  url: text("url").notNull(),
  accountId: text("account_id").notNull(),
  livemode: boolean("livemode").notNull(),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  challenge: text("challenge"),
  credentialFingerprint: text("credential_fingerprint"),
}, (table) => [primaryKey({ columns: [table.connectionId, table.kind] })]);

export const receivableReviews = pgTable("receivable_reviews", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  invoiceId: uuid("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
  reviewedBy: uuid("reviewed_by").references(() => users.id, { onDelete: "set null" }),
  projectionVersion: integer("projection_version").notNull(),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("receivable_review_version_idx").on(table.invoiceId, table.projectionVersion)]);

export const receivablesProductEvents = pgTable("receivables_product_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").references(() => orgs.id, { onDelete: "cascade" }),
  event: text("event").notNull(),
  dedupeKey: text("dedupe_key").unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("receivables_product_events_org_idx").on(table.orgId, table.event, table.createdAt)]);

export const failureCategoryEnum = pgEnum("failure_category", [
  "soft",
  "expired",
  "hard",
  "invoice_unpaid",
  "unknown",
]);
export const dunningStatusEnum = pgEnum("dunning_status", [
  "approved",
  "pending",
  "awaiting_approval",
  "sending",
  "sent",
  "manual_sent",
  "partially_sent",
  "paused",
  "skipped",
  "failed",
  "cancelled",
]);
export const planStatusEnum = pgEnum("plan_status", [
  "trialing",
  "active",
  "past_due",
  "unpaid",
  "canceled",
  "incomplete",
  "incomplete_expired",
  "paused",
  "read_only",
]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  emailNormalized: text("email_normalized").notNull().default(""),
  passwordHash: text("password_hash"),
  name: text("name"),
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  sessionVersion: integer("session_version").notNull().default(0),
  passwordChangedAt: timestamp("password_changed_at", { withTimezone: true }),
  status: text("status").notNull().default("active"),
  mfaEnabled: boolean("mfa_enabled").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** Account role. Only "admin" can access /admin analytics. */
  role: text("role").notNull().default("user"),
  signupReferrerDomain: text("signup_referrer_domain"),
  signupCountry: text("signup_country"),
  signupSource: text("signup_source"),
}, (t) => [uniqueIndex("users_email_normalized_uq").on(t.emailNormalized)]);

export const accounts = pgTable("accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  provider: text("provider").notNull(),
  providerAccountId: text("provider_account_id").notNull(),
  refreshToken: text("refresh_token"),
  accessToken: text("access_token"),
  expiresAt: integer("expires_at"),
  tokenType: text("token_type"),
  scope: text("scope"),
  idToken: text("id_token"),
}, (t) => [uniqueIndex("accounts_provider_account_uq").on(t.provider, t.providerAccountId)]);

export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  sessionToken: text("session_token").notNull().unique(),
  expires: timestamp("expires", { withTimezone: true }).notNull(),
});

export const verificationTokens = pgTable("verification_tokens", {
  identifier: text("identifier").notNull(),
  token: text("token").notNull().unique(),
  expires: timestamp("expires", { withTimezone: true }).notNull(),
});

export const orgs = pgTable("orgs", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerUserId: uuid("owner_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  brandName: text("brand_name").notNull(),
  replyToEmail: text("reply_to_email").notNull(),
  dunningInstruction: text("dunning_instruction").$type<DunningInstruction>(),
  replyToVerifiedAt: timestamp("reply_to_verified_at", { withTimezone: true }),
  senderIdentityMode: text("sender_identity_mode").notNull().default("platform"),
  defaultMailboxConnectionId: uuid("default_mailbox_connection_id"),
  timezone: text("timezone").notNull().default("America/New_York"),
  invoiceVolumeBracket: text("invoice_volume_bracket"),
  invoicingPlatform: text("invoicing_platform"),
  sendingStatus: text("sending_status").notNull().default("active"),
  sendingSuspendedAt: timestamp("sending_suspended_at", { withTimezone: true }),
  sendingSuspendedReason: text("sending_suspended_reason"),
  approvalDigestLastSentAt: timestamp("approval_digest_last_sent_at", { withTimezone: true }),
  /** First time the workspace crossed its invoice-volume cap; drives the grace window. */
  quotaExceededSince: timestamp("quota_exceeded_since", { withTimezone: true }),
  /** First successful live restricted-key connection; drives the MFA grace window. */
  liveKeyFirstConnectedAt: timestamp("live_key_first_connected_at", { withTimezone: true }),
  /** Last weekly recovery digest delivery, used for 7-day de-duplication. */
  recoveryDigestLastSentAt: timestamp("recovery_digest_last_sent_at", { withTimezone: true }),
  recoveryDigestEnabled: boolean("recovery_digest_enabled").notNull().default(true),
  receivableAlertPreferences: jsonb("receivable_alert_preferences").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("orgs_owner_user_uq").on(t.ownerUserId)]);

export const stripeConnections = pgTable("stripe_connections", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  label: text("label"),
  stripeAccountId: text("stripe_account_id"),
  accessTokenEncrypted: text("access_token_encrypted"),
  scope: text("scope"),
  status: text("status").notNull().default("disconnected"), // active | disconnected
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  syncStatus: text("sync_status"),
  syncDetails: jsonb("sync_details").$type<Record<string, unknown>>(),
  syncAttemptedAt: timestamp("sync_attempted_at", { withTimezone: true }),
  syncFailures: integer("sync_failures").notNull().default(0),
  sendLockedReason: text("send_locked_reason"),
  webhookSecretEncrypted: text("webhook_secret_encrypted"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("stripe_connections_account_uq").on(t.stripeAccountId),
]);

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connectionId: uuid("connection_id").notNull().references(() => stripeConnections.id, { onDelete: "cascade" }),
    stripeCustomerId: text("stripe_customer_id"),
    email: text("email").notNull(),
    name: text("name"),
    billingContacts: jsonb("billing_contacts").$type<string[]>().default([]),
  /** Stripe customer metadata, used for Growth rule segmentation. */
  metadata: jsonb("metadata").$type<Record<string, string>>().notNull().default({}),
  },
  (t) => [
    uniqueIndex("customers_conn_stripe_uq").on(t.connectionId, t.stripeCustomerId),
    uniqueIndex("customers_id_connection_uq").on(t.id, t.connectionId),
  ]
);

export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connectionId: uuid("connection_id").notNull().references(() => stripeConnections.id, { onDelete: "cascade" }),
    stripeInvoiceId: text("stripe_invoice_id").notNull().unique(),
    customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
    amountDue: integer("amount_due").notNull(), // cents
    amountTotal: integer("amount_total").notNull().default(0),
    amountRemaining: integer("amount_remaining").notNull().default(0),
    amountPaid: integer("amount_paid").notNull().default(0),
    currency: text("currency").notNull().default("usd"),
    status: text("status").notNull().default("open"), // open | paid | void | uncollectible
    dueDate: timestamp("due_date", { withTimezone: true }).notNull(),
    hostedUrl: text("hosted_url"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdAtStripe: timestamp("created_at_stripe", { withTimezone: true }).notNull().defaultNow(),
    disputeOpen: boolean("dispute_open").notNull().default(false),
    promisedPaymentDate: timestamp("promised_payment_date", { withTimezone: true }),
    backfillStatus: text("backfill_status"), // null=native | imported | confirmed
    remoteStatusCheckedAt: timestamp("remote_status_checked_at", { withTimezone: true }),
    stripeProjectionVersion: integer("stripe_projection_version").notNull().default(0),
    stripePaymentContext: jsonb("stripe_payment_context").$type<Record<string, unknown>>(),
    /** Set when the engine skipped this invoice because the workspace is over quota. */
    dunningHeldAt: timestamp("dunning_held_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("invoices_id_connection_uq").on(t.id, t.connectionId),
    foreignKey({ name: "invoices_customer_connection_fk", columns: [t.customerId, t.connectionId], foreignColumns: [customers.id, customers.connectionId] }).onDelete("cascade"),
  ]
);

export const externalPayments = pgTable("external_payments", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  connectionId: uuid("connection_id").notNull().references(() => stripeConnections.id, { onDelete: "cascade" }),
  invoiceId: uuid("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
  replacesId: uuid("replaces_id"),
  status: text("status").notNull().default("reported"),
  version: integer("version").notNull().default(0),
  amount: integer("amount").notNull(),
  currency: text("currency").notNull(),
  paidOn: text("paid_on").notNull(),
  method: text("method").notNull(),
  reference: text("reference"),
  referenceNormalized: text("reference_normalized"),
  note: text("note"),
  recordedBy: uuid("recorded_by").references(() => users.id, { onDelete: "set null" }),
  verifiedBy: uuid("verified_by").references(() => users.id, { onDelete: "set null" }),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  closedBy: uuid("closed_by").references(() => users.id, { onDelete: "set null" }),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  reason: text("reason"),
  stripeInvoicePaymentId: text("stripe_invoice_payment_id"),
  stripeAmount: integer("stripe_amount"),
  stripeMatchedAt: timestamp("stripe_matched_at", { withTimezone: true }),
  stripePaidAt: timestamp("stripe_paid_at", { withTimezone: true }),
  stripePaymentKind: text("stripe_payment_kind"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  foreignKey({ columns: [t.replacesId], foreignColumns: [t.id] }),
  index("external_payments_invoice_idx").on(t.invoiceId, t.status),
  uniqueIndex("external_payments_reference_uq").on(t.orgId, t.method, t.referenceNormalized).where(sql`status IN ('reported', 'pending_reconciliation', 'verified')`),
  uniqueIndex("external_payments_replacement_uq").on(t.replacesId).where(sql`status IN ('reported', 'pending_reconciliation', 'verified')`),
  uniqueIndex("external_payments_stripe_link_uq").on(t.connectionId, t.stripeInvoicePaymentId).where(sql`status = 'verified'`),
]);

export const receivableCases = pgTable("receivable_cases", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  connectionId: uuid("connection_id").notNull().references(() => stripeConnections.id, { onDelete: "cascade" }),
  invoiceId: uuid("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  status: text("status").notNull(),
  version: integer("version").notNull().default(0),
  dueDate: text("due_date"),
  dueAt: timestamp("due_at", { withTimezone: true }),
  amount: integer("amount"),
  baselinePaid: integer("baseline_paid"),
  currency: text("currency"),
  source: text("source"),
  note: text("note"),
  followupDate: text("followup_date"),
  reason: text("reason"),
  checkedAt: timestamp("checked_at", { withTimezone: true }),
  retryAt: timestamp("retry_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("receivable_cases_active_idx").on(t.invoiceId, t.kind).where(sql`status in ('active', 'open')`),
  index("receivable_cases_due_idx").on(t.kind, t.status, t.dueAt)]);

export const receivableCaseEvents = pgTable("receivable_case_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  connectionId: uuid("connection_id").notNull().references(() => stripeConnections.id, { onDelete: "cascade" }),
  invoiceId: uuid("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
  caseId: uuid("case_id").references(() => receivableCases.id, { onDelete: "cascade" }),
  eventType: text("event_type").notNull(),
  source: text("source").notNull(),
  actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
  idempotencyKey: text("idempotency_key").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("receivable_case_events_key_idx").on(t.invoiceId, t.idempotencyKey),
  index("receivable_case_events_activity_idx").on(t.invoiceId, t.occurredAt)]);

export const receivableTasks = pgTable("receivable_tasks", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  connectionId: uuid("connection_id").notNull().references(() => stripeConnections.id, { onDelete: "cascade" }),
  invoiceId: uuid("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
  caseId: uuid("case_id").references(() => receivableCases.id, { onDelete: "cascade" }),
  taskType: text("task_type").notNull(),
  status: text("status").notNull(),
  assignedTo: uuid("assigned_to").references(() => users.id, { onDelete: "set null" }),
  priority: integer("priority").notNull().default(0),
  title: text("title"),
  description: text("description"),
  snoozedUntil: timestamp("snoozed_until", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdFromEventId: uuid("created_from_event_id").references(() => receivableCaseEvents.id, { onDelete: "set null" }),
  idempotencyKey: text("idempotency_key"),
  version: integer("version").notNull().default(0),
  dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("receivable_tasks_case_type_idx").on(t.caseId, t.taskType),
  uniqueIndex("receivable_tasks_invoice_key_uq").on(t.invoiceId, t.idempotencyKey),
  index("receivable_tasks_due_idx").on(t.orgId, t.status, t.dueAt)]);

export const copilotDraftVersions = pgTable("copilot_draft_versions", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  invoiceId: uuid("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
  eventId: uuid("event_id").notNull().references(() => dunningEvents.id, { onDelete: "cascade" }),
  actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
  locale: text("locale").notNull(),
  tone: text("tone").notNull(),
  variant: text("variant").notNull(),
  source: text("source").notNull(),
  model: text("model"),
  promptVersion: integer("prompt_version").notNull(),
  schemaVersion: integer("schema_version").notNull(),
  templateVersion: integer("template_version").notNull(),
  factsFingerprint: text("facts_fingerprint").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("copilot_drafts_event_created_idx").on(t.eventId, t.createdAt.desc()),
  uniqueIndex("copilot_drafts_facts_uq").on(t.eventId, t.factsFingerprint, t.locale, t.tone, t.variant, t.source,
    sql`coalesce(${t.model}, '')`, t.promptVersion, t.schemaVersion),
]);

export const paymentFacts = pgTable("payment_facts", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  connectionId: uuid("connection_id").notNull().references(() => stripeConnections.id, { onDelete: "cascade" }),
  invoiceId: uuid("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
  externalPaymentId: uuid("external_payment_id").references(() => externalPayments.id, { onDelete: "set null" }),
  sourceId: text("source_id").notNull(),
  kind: text("kind").notNull(),
  currency: text("currency").notNull(),
  amount: integer("amount").notNull(),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
  fundingId: text("funding_id"),
  fundingAmount: integer("funding_amount"),
  active: boolean("active").notNull().default(true),
}, (t) => [
  uniqueIndex("payment_facts_source_uq").on(t.connectionId, t.sourceId),
  index("payment_facts_report_idx").on(t.orgId, t.occurredAt, t.currency),
  index("payment_facts_invoice_idx").on(t.invoiceId),
  index("payment_facts_funding_idx").on(t.connectionId, t.fundingId),
]);

export const recoveryAttributions = pgTable("recovery_attributions", {
  id: uuid("id").primaryKey().defaultRandom(),
  paymentFactId: uuid("payment_fact_id").notNull().references(() => paymentFacts.id, { onDelete: "cascade" }),
  ruleVersion: integer("rule_version").notNull(),
  revision: integer("revision").notNull(),
  attributionClass: text("attribution_class").notNull(),
  confidence: text("confidence").notNull(),
  evidence: jsonb("evidence").$type<Record<string, unknown>>().notNull(),
  current: boolean("current").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("recovery_attributions_revision_uq").on(t.paymentFactId, t.revision),
  uniqueIndex("recovery_attributions_current_uq").on(t.paymentFactId).where(sql`current`),
]);

export const paymentLedgerCoverage = pgTable("payment_ledger_coverage", {
  connectionId: uuid("connection_id").primaryKey().references(() => stripeConnections.id, { onDelete: "cascade" }),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  credentialsFingerprint: text("credentials_fingerprint").notNull(),
  cursor: text("cursor"),
  scanStartedAt: timestamp("scan_started_at", { withTimezone: true }),
  lastCompleteAt: timestamp("last_complete_at", { withTimezone: true }),
  coveredThrough: timestamp("covered_through", { withTimezone: true }),
  failureCode: text("failure_code"),
});

export const paymentFailures = pgTable("payment_failures", {
  id: uuid("id").primaryKey().defaultRandom(),
  connectionId: uuid("connection_id").notNull().references(() => stripeConnections.id, { onDelete: "cascade" }),
  invoiceId: uuid("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
  declineCode: text("decline_code"),
  failureCategory: failureCategoryEnum("failure_category").notNull(),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  resolution: text("resolution"), // stripe_auto | our_flow
}, (t) => [
  foreignKey({ name: "payment_failures_invoice_connection_fk", columns: [t.invoiceId, t.connectionId], foreignColumns: [invoices.id, invoices.connectionId] }).onDelete("cascade"),
  index("payment_failures_invoice_activity_idx").on(t.invoiceId, t.connectionId, t.occurredAt.desc()),
]);

export const dunningRules = pgTable(
  "dunning_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
    category: failureCategoryEnum("category").notNull(),
    offsetDays: integer("offset_days").notNull(),
    tone: text("tone").notNull().default("friendly"), // friendly | firm | final
    recipients: jsonb("recipients").$type<string[]>().notNull().default(["billing"]),
    requireApproval: boolean("require_approval").notNull().default(true),
    enabled: boolean("enabled").notNull().default(true),
    version: integer("version").notNull().default(1),
    /** after_failure = chase an overdue/failed invoice; before_due = remind ahead of the due date. */
    trigger: text("trigger").notNull().default("after_failure"),
    /** Growth-only segmentation. Null bounds mean "no constraint". */
    minAmountCents: integer("min_amount_cents"),
    maxAmountCents: integer("max_amount_cents"),
    customerScope: text("customer_scope").notNull().default("any"), // any | new | existing
    metadataKey: text("metadata_key"),
    metadataValue: text("metadata_value"),
  },
  (t) => [uniqueIndex("dunning_rules_uq").on(t.orgId, t.category, t.offsetDays)]
);

export const dunningEvents = pgTable("dunning_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  invoiceId: uuid("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
  ruleId: uuid("rule_id").notNull().references(() => dunningRules.id, { onDelete: "cascade" }),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull().defaultNow(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  status: dunningStatusEnum("status").notNull().default("pending"),
  emailMessageId: text("email_message_id"),
  approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "set null" }),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  approvalHash: text("approval_hash"),
  manualSendSnapshot: jsonb("manual_send_snapshot").$type<Record<string, unknown>>(),
  ruleVersion: integer("rule_version").notNull().default(1),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  attempts: integer("attempts").notNull().default(0),
  cancelReason: text("cancel_reason"),
  caseReviewRequired: boolean("case_review_required").notNull().default(false),
  caseReviewVersion: integer("case_review_version").notNull().default(0),
  /** Automation authorization active when this event was enqueued for auto-send. */
  authorizationId: uuid("authorization_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("dunning_events_invoice_rule_uq").on(t.invoiceId, t.ruleId)]);

export const suppressionList = pgTable("suppression_list", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  reason: text("reason").notNull().default("unsubscribed"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("suppression_org_email_uq").on(t.orgId, t.email)]);

export const plansBilling = pgTable("plans_billing", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  plan: text("plan").notNull().default("free"), // free | starter | growth | scale
  billingCycle: text("billing_cycle"), // month | quarter | year (paid plans only)
  stripeSubscriptionId: text("stripe_subscription_id"),
  stripeCustomerId: text("stripe_customer_id"),
  stripePriceId: text("stripe_price_id"),
  status: planStatusEnum("status"),
  pastDueSince: timestamp("past_due_since", { withTimezone: true }),
  cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
  currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
  trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  billingHold: boolean("billing_hold").notNull().default(false),
  /** Set once the account's one-time 30-day refund window on a quarterly/annual term was used. */
  firstTermRefundUsedAt: timestamp("first_term_refund_used_at", { withTimezone: true }),

  // --- Subscription lifecycle (0018) -------------------------------------
  /** local_trial | creem | contract | platform_admin. */
  billingSource: text("billing_source").notNull().default("creem"),
  /** Current effective tier, owned by Oweline (not derived from the provider product). */
  entitlementTier: text("entitlement_tier"),
  entitlementCycle: text("entitlement_cycle"),
  /** When the currently effective entitlement window ends. */
  entitlementUntil: timestamp("entitlement_until", { withTimezone: true }),
  /** How far the customer has actually paid. A time fact, not a plan fact. */
  paidThrough: timestamp("paid_through", { withTimezone: true }),
  currentPeriodStart: timestamp("current_period_start", { withTimezone: true }),
  /** Next charge date. Distinct from currentPeriodEnd: a term can end without a renewal. */
  nextChargeAt: timestamp("next_charge_at", { withTimezone: true }),
  providerStatus: text("provider_status"),
  // --- Scheduled (period-end) change -------------------------------------
  pendingTier: text("pending_tier"),
  pendingCycle: text("pending_cycle"),
  pendingKind: text("pending_kind"),
  pendingEffectiveAt: timestamp("pending_effective_at", { withTimezone: true }),
  pendingRequestId: uuid("pending_request_id"),
  // --- Sync bookkeeping ---------------------------------------------------
  /** synced | awaiting_payment | external_change | conflict | failed */
  syncState: text("sync_state").notNull().default("synced"),
  lastSuccessfulSyncAt: timestamp("last_successful_sync_at", { withTimezone: true }),
  catalogVersion: integer("catalog_version").notNull().default(1),
  /** CAS token for concurrent plan changes. */
  rowVersion: integer("row_version").notNull().default(1),
}, (t) => [
  uniqueIndex("plans_billing_user_uq").on(t.userId),
  uniqueIndex("plans_billing_subscription_uq").on(t.stripeSubscriptionId),
  uniqueIndex("plans_billing_customer_uq").on(t.stripeCustomerId),
]);

/**
 * Append-only windows of paid entitlement. The source records why the window
 * exists (trial, payment, contract, admin, downgrade_effect) so every
 * entitlement at any point in time can be explained.
 */
export const entitlementSegments = pgTable("entitlement_segments", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tier: text("tier").notNull(),
  cycle: text("cycle"),
  validFrom: timestamp("valid_from", { withTimezone: true }).notNull(),
  validUntil: timestamp("valid_until", { withTimezone: true }),
  /** trial | payment | contract | admin | downgrade_effect */
  source: text("source").notNull(),
  /** Transaction id, change request id or contract id. */
  reference: text("reference"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("entitlement_segments_user_from_idx").on(t.userId, t.validFrom),
  uniqueIndex("entitlement_segments_payment_reference_uq").on(t.userId, t.reference).where(sql`${t.source} = 'payment' and ${t.reference} is not null`),
]);

/** A user's explicit request to change their subscription. */
export const adminPlanGrants = pgTable("admin_plan_grants", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tier: text("tier").notNull(), // starter | growth
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  reason: text("reason"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("admin_plan_grants_user_idx").on(t.userId, t.startsAt),
]);

export const billingChangeRequests = pgTable("billing_change_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** upgrade | downgrade | cycle_change | refund */
  kind: text("kind").notNull(),
  fromTier: text("from_tier"),
  fromCycle: text("from_cycle"),
  toTier: text("to_tier"),
  toCycle: text("to_cycle"),
  fromProductId: text("from_product_id"),
  toProductId: text("to_product_id"),
  status: text("status").notNull().default("draft"),
  effectiveAt: timestamp("effective_at", { withTimezone: true }),
  estimatedCreditCents: integer("estimated_credit_cents"),
  estimatedChargeCents: integer("estimated_charge_cents"),
  estimatedTaxCents: integer("estimated_tax_cents"),
  estimatedTotalCents: integer("estimated_total_cents"),
  /** estimate | provider */
  quoteKind: text("quote_kind").notNull().default("estimate"),
  snapshotVersion: integer("snapshot_version").notNull().default(1),
  subscriptionId: text("subscription_id"),
  attemptId: text("attempt_id"),
  idempotencyKey: text("idempotency_key"),
  lastError: text("last_error"),
  supersedesId: uuid("supersedes_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  appliedAt: timestamp("applied_at", { withTimezone: true }),
}, (t) => [
  index("billing_change_requests_user_created_idx").on(t.userId, t.createdAt),
]);

/** Read-only mirror of provider transactions, used as billing evidence. */
export const billingTransactions = pgTable("billing_transactions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  provider: text("provider").notNull().default("creem"),
  transactionId: text("transaction_id").notNull(),
  subscriptionId: text("subscription_id"),
  orderId: text("order_id"),
  /** payment | refund | dispute */
  type: text("type").notNull().default("payment"),
  status: text("status").notNull().default("paid"),
  amountCents: integer("amount_cents").notNull().default(0),
  paidCents: integer("paid_cents").notNull().default(0),
  taxCents: integer("tax_cents").notNull().default(0),
  discountCents: integer("discount_cents").notNull().default(0),
  refundedCents: integer("refunded_cents").notNull().default(0),
  currency: text("currency").notNull().default("USD"),
  periodStart: timestamp("period_start", { withTimezone: true }),
  periodEnd: timestamp("period_end", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  paidAt: timestamp("paid_at", { withTimezone: true }),
}, (t) => [
  uniqueIndex("billing_transactions_provider_tx_uq").on(t.provider, t.transactionId),
  index("billing_transactions_user_created_idx").on(t.userId, t.createdAt),
]);

/** Persistent per-resource lock state used when a downgrade takes effect. */
export const resourceEntitlementState = pgTable("resource_entitlement_state", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  /** stripe_connection | sending_domain | mailbox_connection | reply_to */
  resourceType: text("resource_type").notNull(),
  resourceId: text("resource_id").notNull(),
  /** active | plan_locked | scheduled_lock | user_paused | security_locked */
  state: text("state").notNull().default("active"),
  reason: text("reason"),
  lockAt: timestamp("lock_at", { withTimezone: true }),
  selectedForRetention: boolean("selected_for_retention").notNull().default(false),
  unlockCondition: text("unlock_condition"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("resource_entitlement_state_uq").on(t.resourceType, t.resourceId),
  index("resource_entitlement_state_org_idx").on(t.orgId, t.resourceType),
]);

export const auditReports = pgTable("audit_reports", {
  id: uuid("id").primaryKey().defaultRandom(),
  token: text("token").notNull().unique(),
  orgId: uuid("org_id").references(() => orgs.id, { onDelete: "set null" }),
  summaryJson: jsonb("summary_json").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const notificationChannels = pgTable("notification_channels", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  channel: text("channel").notNull(), // email | telegram | slack
  target: text("target").notNull(), // email address or telegram chat id
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("notification_channels_org_kind_target_uq").on(t.orgId, t.channel, t.target)]);

export const receivableAlertScanState = pgTable("receivable_alert_scan_state", {
  key: text("key").primaryKey(),
  orgId: uuid("org_id").references(() => orgs.id, { onDelete: "cascade" }),
  cursor: uuid("cursor"),
});

export const receivableAlerts = pgTable("receivable_alerts", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  invoiceId: uuid("invoice_id").references(() => invoices.id, { onDelete: "cascade" }),
  category: text("category").notNull(),
  key: text("key").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  href: text("href").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  readAt: timestamp("read_at", { withTimezone: true }),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
}, (t) => [
  uniqueIndex("receivable_alerts_org_key_uq").on(t.orgId, t.key),
  index("receivable_alerts_org_created_idx").on(t.orgId, t.createdAt.desc()),
]);

export const receivableAlertDeliveries = pgTable("receivable_alert_deliveries", {
  id: uuid("id").primaryKey().defaultRandom(),
  alertId: uuid("alert_id").notNull().references(() => receivableAlerts.id, { onDelete: "cascade" }),
  channelId: uuid("channel_id").notNull().references(() => notificationChannels.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  token: uuid("token"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  lastError: text("last_error"),
}, (t) => [
  uniqueIndex("receivable_alert_delivery_target_uq").on(t.alertId, t.channelId),
  index("receivable_alert_delivery_due_idx").on(t.status, t.nextAttemptAt),
]);

export const stripeEvents = pgTable("stripe_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: text("event_id").notNull().unique(),
  type: text("type").notNull(),
  source: text("source").notNull().default("connect"),
  livemode: boolean("livemode").notNull().default(false),
  accountId: text("account_id"),
  connectionId: uuid("connection_id").references(() => stripeConnections.id, { onDelete: "cascade" }),
  objectId: text("object_id"),
  apiVersion: text("api_version"),
  connectionFingerprint: text("connection_fingerprint"),
  eventCreatedAt: timestamp("event_created_at", { withTimezone: true }),
  leaseToken: text("lease_token"),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
  processedAt: timestamp("processed_at", { withTimezone: true }),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("stripe_events_due_idx").on(t.nextAttemptAt).where(
    sql`${t.connectionId} is not null and ${t.processedAt} is null and ${t.nextAttemptAt} is not null`,
  ),
  index("stripe_events_connection_idx").on(t.connectionId),
]);

/** Server-only provider account and vendor-policy control plane. */
export const emailProviderAccounts = pgTable("email_provider_accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  provider: text("provider").notNull(),
  role: text("role").notNull(),
  region: text("region").notNull().default("us-east-1"),
  credentialRef: text("credential_ref").notNull(),
  policyStatus: text("policy_status").notNull().default("policy_pending"),
  approvalReference: text("approval_reference"),
  receivablesApproval: jsonb("receivables_approval").$type<Record<string, unknown>>(),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  enabled: boolean("enabled").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("email_provider_accounts_provider_role_uq").on(t.provider, t.role)]);

/** Domains provisioned in Oweline's Resend team for tenant-owned From addresses. */
export const emailSenderDomains = pgTable("email_sender_domains", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  providerAccountId: uuid("provider_account_id").references(() => emailProviderAccounts.id, { onDelete: "set null" }),
  provider: text("provider").notNull().default("resend"),
  providerDomainId: text("provider_domain_id"),
  domain: text("domain").notNull(),
  status: text("status").notNull().default("not_started"),
  region: text("region").notNull().default("us-east-1"),
  fromName: text("from_name"),
  fromLocalPart: text("from_local_part"),
  isDefault: boolean("is_default").notNull().default(false),
  dnsRecords: jsonb("dns_records").$type<Record<string, unknown>[]>().notNull().default([]),
  ownershipStatus: text("ownership_status").notNull().default("reserved"),
  ownershipVerifiedAt: timestamp("ownership_verified_at", { withTimezone: true }),
  reservationExpiresAt: timestamp("reservation_expires_at", { withTimezone: true }),
  providerState: text("provider_state"),
  healthStatus: text("health_status").notNull().default("unknown"),
  lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
  lastHealthCheckedAt: timestamp("last_health_checked_at", { withTimezone: true }),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  sendingKeyEncrypted: text("sending_key_encrypted"),
  sendingKeyId: text("sending_key_id"),
  identityRevision: integer("identity_revision").notNull().default(1),
  disabledAt: timestamp("disabled_at", { withTimezone: true }),
  releasedAt: timestamp("released_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("email_sender_domains_domain_uq").on(t.domain).where(sql`${t.releasedAt} is null`),
  uniqueIndex("email_sender_domains_provider_id_uq").on(t.providerDomainId),
  index("email_sender_domains_org_idx").on(t.orgId, t.createdAt),
]);

export const emailDomainOwnershipChallenges = pgTable("email_domain_ownership_challenges", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  domainId: uuid("domain_id").notNull().references(() => emailSenderDomains.id, { onDelete: "cascade" }),
  recordName: text("record_name").notNull(),
  recordValue: text("record_value").notNull(),
  status: text("status").notNull().default("pending"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("email_domain_ownership_domain_idx").on(t.domainId, t.createdAt)]);

/** Verified Reply-To addresses. Starter uses only the owner's verified login email. */
export const emailReplyAddresses = pgTable("email_reply_addresses", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  emailNorm: text("email_norm").notNull(),
  status: text("status").notNull().default("pending"),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  isDefault: boolean("is_default").notNull().default(false),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("email_reply_addresses_org_email_uq").on(t.orgId, t.emailNorm),
  index("email_reply_addresses_org_idx").on(t.orgId, t.createdAt),
]);

/** OAuth mailbox connections. P1 supports Google primary-address send-only. */
export const mailboxConnections = pgTable("mailbox_connections", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  providerAccountId: uuid("provider_account_id").references(() => emailProviderAccounts.id, { onDelete: "set null" }),
  provider: text("provider").notNull(),
  transportKind: text("transport_kind").notNull().default("gmail_api"),
  providerSubject: text("provider_subject").notNull(),
  issuer: text("issuer").notNull(),
  providerTenantId: text("provider_tenant_id"),
  primaryEmail: text("primary_email").notNull(),
  emailNorm: text("email_norm").notNull(),
  fromName: text("from_name"),
  grantedScopes: jsonb("granted_scopes").$type<string[]>().notNull().default([]),
  status: text("status").notNull().default("oauth_pending"),
  healthStatus: text("health_status").notNull().default("unknown"),
  lastHealthCheckedAt: timestamp("last_health_checked_at", { withTimezone: true }),
  identityRevision: integer("identity_revision").notNull().default(1),
  capabilitiesJson: jsonb("capabilities_json").$type<Record<string, unknown>>().notNull().default({}),
  capabilitiesCheckedAt: timestamp("capabilities_checked_at", { withTimezone: true }),
  fromValidatedAt: timestamp("from_validated_at", { withTimezone: true }),
  lastAuthenticatedAt: timestamp("last_authenticated_at", { withTimezone: true }),
  lastRefreshedAt: timestamp("last_refreshed_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  disconnectedReason: text("disconnected_reason"),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("mailbox_connections_provider_subject_uq").on(t.provider, t.providerSubject),
  uniqueIndex("mailbox_connections_org_email_uq").on(t.orgId, t.emailNorm),
  index("mailbox_connections_org_idx").on(t.orgId, t.createdAt),
]);

export const mailboxCredentials = pgTable("mailbox_credentials", {
  connectionId: uuid("connection_id").primaryKey().references(() => mailboxConnections.id, { onDelete: "cascade" }),
  accessTokenEncrypted: text("access_token_encrypted").notNull(),
  refreshTokenEncrypted: text("refresh_token_encrypted"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  keyVersion: integer("key_version").notNull().default(1),
  credentialVersion: integer("credential_version").notNull().default(1),
  rotatedAt: timestamp("rotated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** SMTP auth codes are isolated from OAuth tokens and never returned by APIs. */
export const mailboxSmtpCredentials = pgTable("mailbox_smtp_credentials", {
  connectionId: uuid("connection_id").primaryKey().references(() => mailboxConnections.id, { onDelete: "cascade" }),
  secretEncrypted: text("secret_encrypted").notNull(),
  secretLast4: text("secret_last4"),
  credentialVersion: integer("credential_version").notNull().default(1),
  validatedAt: timestamp("validated_at", { withTimezone: true }),
  rotatedAt: timestamp("rotated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const mailboxAliases = pgTable("mailbox_aliases", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  connectionId: uuid("connection_id").notNull().references(() => mailboxConnections.id, { onDelete: "cascade" }),
  address: text("address").notNull(),
  addressNorm: text("address_norm").notNull(),
  permissionSource: text("permission_source").notNull().default("primary"),
  enabled: boolean("enabled").notNull().default(true),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("mailbox_aliases_connection_address_uq").on(t.connectionId, t.addressNorm)]);

export const mailboxOauthStates = pgTable("mailbox_oauth_states", {
  id: uuid("id").primaryKey().defaultRandom(),
  stateHash: text("state_hash").notNull().unique(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  sessionId: text("session_id").notNull(),
  sessionVersion: integer("session_version").notNull(),
  provider: text("provider").notNull().default("google"),
  purpose: text("purpose").notNull().default("gmail_send"),
  codeVerifierEncrypted: text("code_verifier_encrypted").notNull(),
  nonceHash: text("nonce_hash"),
  redirectUri: text("redirect_uri").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Invite/contract gate for optional transport channels. */
export const orgEmailTransportEntitlements = pgTable("org_email_transport_entitlements", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  transportKind: text("transport_kind").notNull(),
  provider: text("provider").notNull(),
  status: text("status").notNull().default("active"),
  contractReference: text("contract_reference"),
  maxConnections: integer("max_connections").notNull().default(1),
  validUntil: timestamp("valid_until", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("org_email_transport_entitlements_org_provider_uq")
    .on(t.orgId, t.transportKind, t.provider),
]);

export const byoEspContracts = pgTable("byo_esp_contracts", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  status: text("status").notNull().default("pending"),
  approvalReference: text("approval_reference"),
  allowedDomains: jsonb("allowed_domains").$type<string[]>().notNull().default([]),
  maxRecipientsPerMonth: integer("max_recipients_per_month").notNull().default(0),
  validUntil: timestamp("valid_until", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("byo_esp_contracts_org_provider_uq").on(t.orgId, t.provider),
]);

export const byoEspConnections = pgTable("byo_esp_connections", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  domain: text("domain").notNull(),
  fromEmail: text("from_email").notNull(),
  fromName: text("from_name"),
  credentialEncrypted: text("credential_encrypted").notNull(),
  credentialVersion: integer("credential_version").notNull().default(1),
  webhookRouteTokenHash: text("webhook_route_token_hash"),
  webhookSecretEncrypted: text("webhook_secret_encrypted"),
  status: text("status").notNull().default("pending"),
  fromValidatedAt: timestamp("from_validated_at", { withTimezone: true }),
  identityRevision: integer("identity_revision").notNull().default(1),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("byo_esp_connections_org_domain_uq").on(t.orgId, t.domain),
  index("byo_esp_connections_org_idx").on(t.orgId, t.createdAt),
]);

/** Short-lived ownership challenges for adding a Reply-To mailbox. */
export const emailIdentityChallenges = pgTable("email_identity_challenges", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  emailNorm: text("email_norm").notNull(),
  codeHmac: text("code_hmac").notNull(),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdIpHash: text("created_ip_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("email_identity_challenges_lookup_idx").on(t.orgId, t.emailNorm, t.createdAt)]);

/** Optional sender identity override for one Stripe account. */
export const stripeConnectionSenderOverrides = pgTable("stripe_connection_sender_overrides", {
  connectionId: uuid("connection_id").primaryKey().references(() => stripeConnections.id, { onDelete: "cascade" }),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  senderDomainId: uuid("sender_domain_id").references(() => emailSenderDomains.id, { onDelete: "set null" }),
  mode: text("mode").notNull().default("inherit"),
  fromName: text("from_name"),
  fromLocalPart: text("from_local_part"),
  replyToAddressId: uuid("reply_to_address_id").references(() => emailReplyAddresses.id, { onDelete: "set null" }),
  mailboxConnectionId: uuid("mailbox_connection_id").references(() => mailboxConnections.id, { onDelete: "set null" }),
  byoEspConnectionId: uuid("byo_esp_connection_id").references(() => byoEspConnections.id, { onDelete: "set null" }),
  identityRevision: integer("identity_revision").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const emailOutbox = pgTable("email_outbox", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").references(() => orgs.id, { onDelete: "cascade" }),
  connectionId: uuid("connection_id").references(() => stripeConnections.id, { onDelete: "set null" }),
  providerAccountId: uuid("provider_account_id").references(() => emailProviderAccounts.id, { onDelete: "set null" }),
  senderDomainId: uuid("sender_domain_id").references(() => emailSenderDomains.id, { onDelete: "set null" }),
  mailboxConnectionId: uuid("mailbox_connection_id").references(() => mailboxConnections.id, { onDelete: "set null" }),
  byoEspConnectionId: uuid("byo_esp_connection_id").references(() => byoEspConnections.id, { onDelete: "set null" }),
  senderSource: text("sender_source").notNull().default("platform"),
  transportKind: text("transport_kind").notNull().default("managed_esp"),
  identityRevision: integer("identity_revision").notNull().default(1),
  credentialVersion: integer("credential_version"),
  purpose: text("purpose").notNull().default("customer"),
  contentHash: text("content_hash"),
  fromEmail: text("from_email"),
  fromName: text("from_name"),
  replyToEmail: text("reply_to_email"),
  toEmail: text("to_email").notNull(),
  subject: text("subject").notNull(),
  html: text("html").notNull(),
  status: text("status").notNull().default("queued"),
  idempotencyKey: text("idempotency_key"),
  providerMessageId: text("provider_message_id"),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("email_outbox_idempotency_uq").on(t.orgId, t.idempotencyKey)]);



export const callOutcomes = pgTable("call_outcomes", {
  id: uuid("id").primaryKey().defaultRandom(),
  invoiceId: uuid("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
  outcome: text("outcome").notNull(), // connected | promised | no_answer
  promisedDate: timestamp("promised_date", { withTimezone: true }),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("call_outcomes_invoice_activity_idx").on(t.invoiceId, t.createdAt.desc())]);

export const authTokens = pgTable("auth_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  purpose: text("purpose").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const userSessions = pgTable("user_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  ipHash: text("ip_hash"),
  userAgentHash: text("user_agent_hash"),
  mfaAt: timestamp("mfa_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("user_sessions_user_idx").on(t.userId)]);

export const userMfa = pgTable("user_mfa", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  secretEncrypted: text("secret_encrypted").notNull(),
  enabledAt: timestamp("enabled_at", { withTimezone: true }),
  lastUsedStep: integer("last_used_step").notNull().default(0),
});

export const mfaRecoveryCodes = pgTable("mfa_recovery_codes", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  codeHash: text("code_hash").notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("mfa_recovery_user_code_uq").on(t.userId, t.codeHash)]);

/** 6-digit email OTP challenges for signup, passwordless login and password reset. */
export const authChallenges = pgTable("auth_challenges", {
  id: uuid("id").primaryKey().defaultRandom(),
  purpose: text("purpose").notNull(), // signup | login | reset
  emailNorm: text("email_norm").notNull(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
  codeHmac: text("code_hmac").notNull(),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdIpHash: text("created_ip_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("auth_challenges_lookup_idx").on(t.emailNorm, t.purpose, t.createdAt)]);

/** Versioned record of which legal documents a user accepted. */
export const userConsents = pgTable("user_consents", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  document: text("document").notNull(),
  version: text("version").notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.userId, t.document, t.version] })]);

export const loginChallenges = pgTable("login_challenges", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  attempts: integer("attempts").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const rateLimitBuckets = pgTable("rate_limit_buckets", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
});

export const checkoutSessions = pgTable("checkout_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  sessionId: text("session_id").notNull().unique(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  stripeCustomerId: text("stripe_customer_id"),
  tier: text("tier").notNull(),
  cycle: text("cycle").notNull().default("month"), // month | quarter | year
  priceId: text("price_id").notNull(),
  status: text("status").notNull().default("reserved"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const securityEvents = pgTable("security_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  orgId: uuid("org_id").references(() => orgs.id, { onDelete: "set null" }),
  type: text("type").notNull(),
  ipHash: text("ip_hash"),
  userAgentHash: text("user_agent_hash"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const systemMailLog = pgTable("system_mail_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  template: text("template").notNull(),
  recipientHash: text("recipient_hash").notNull(),
  status: text("status").notNull().default("queued"),
  providerMessageId: text("provider_message_id"),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const emailDeliveries = pgTable("email_deliveries", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: uuid("event_id").notNull().references(() => dunningEvents.id, { onDelete: "cascade" }),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  recipient: text("recipient").notNull(),
  recipientNorm: text("recipient_norm").notNull(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  status: text("status").notNull().default("queued"),
  outboxId: uuid("outbox_id").references(() => emailOutbox.id, { onDelete: "set null" }),
  providerMessageId: text("provider_message_id"),
  providerAccountId: uuid("provider_account_id").references(() => emailProviderAccounts.id, { onDelete: "set null" }),
  mailboxConnectionId: uuid("mailbox_connection_id").references(() => mailboxConnections.id, { onDelete: "set null" }),
  byoEspConnectionId: uuid("byo_esp_connection_id").references(() => byoEspConnections.id, { onDelete: "set null" }),
  transportKind: text("transport_kind").notNull().default("managed_esp"),
  identityRevision: integer("identity_revision").notNull().default(1),
  credentialVersion: integer("credential_version"),
  attemptState: text("attempt_state").notNull().default("pending"),
  error: text("error"),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  unknownAt: timestamp("unknown_at", { withTimezone: true }),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("email_deliveries_event_recipient_uq").on(t.eventId, t.recipientNorm)]);

export const providerEvents = pgTable("provider_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  provider: text("provider").notNull(),
  providerAccountId: uuid("provider_account_id").references(() => emailProviderAccounts.id, { onDelete: "set null" }),
  providerEventId: text("provider_event_id").notNull(),
  type: text("type").notNull(),
  status: text("status").notNull().default("received"),
  /** Versioned billing intent; excludes customer email and the raw webhook. */
  normalizedPayload: jsonb("normalized_payload").$type<Record<string, unknown>>(),
  payloadVersion: integer("payload_version"),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
  processedAt: timestamp("processed_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("provider_events_provider_account_id_uq").on(t.providerAccountId, t.providerEventId),
]);

/** Atomic recipient-delivery reservation counters. */
export const emailSendingBudgets = pgTable("email_sending_budgets", {
  orgId: uuid("org_id").primaryKey().references(() => orgs.id, { onDelete: "cascade" }),
  monthlyPeriod: text("monthly_period").notNull(),
  monthlyUsed: integer("monthly_used").notNull().default(0),
  dailyPeriod: text("daily_period").notNull(),
  dailyUsed: integer("daily_used").notNull().default(0),
  trialTotalUsed: integer("trial_total_used").notNull().default(0),
  trialUniqueRecipients: integer("trial_unique_recipients").notNull().default(0),
  /** Granted allowance for the current window. Raised on upgrade, lowered on downgrade. */
  grantedMonthly: integer("granted_monthly"),
  grantedDaily: integer("granted_daily"),
  grantedTier: text("granted_tier"),
  grantedReason: text("granted_reason"),
  grantedAt: timestamp("granted_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Append-only ledger of sending-budget grants. */
export const emailSendingGrants = pgTable("email_sending_grants", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  /** monthly | daily */
  counter: text("counter").notNull(),
  granted: integer("granted").notNull(),
  /** tier_start | upgrade_prorated | trial | manual */
  source: text("source").notNull(),
  reference: text("reference"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("email_sending_grants_org_counter_idx").on(t.orgId, t.counter),
]);

export const emailBudgetRecipients = pgTable("email_budget_recipients", {
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  emailNorm: text("email_norm").notNull(),
  firstReservedAt: timestamp("first_reserved_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.orgId, t.emailNorm] })]);

/** Per-recipient transport attempts. Provider message IDs may be absent. */
export const emailDeliveryAttempts = pgTable("email_delivery_attempts", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  outboxId: uuid("outbox_id").references(() => emailOutbox.id, { onDelete: "set null" }),
  mailboxConnectionId: uuid("mailbox_connection_id").references(() => mailboxConnections.id, { onDelete: "set null" }),
  byoEspConnectionId: uuid("byo_esp_connection_id").references(() => byoEspConnections.id, { onDelete: "set null" }),
  transportKind: text("transport_kind").notNull().default("managed_esp"),
  providerAccountId: uuid("provider_account_id").references(() => emailProviderAccounts.id, { onDelete: "set null" }),
  identityRevision: integer("identity_revision").notNull().default(1),
  credentialVersion: integer("credential_version"),
  state: text("state").notNull().default("pending"),
  attemptNo: integer("attempt_no").notNull().default(1),
  providerMessageId: text("provider_message_id"),
  errorCode: text("error_code"),
  retryAt: timestamp("retry_at", { withTimezone: true }),
  leaseToken: text("lease_token"),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
  workerId: text("worker_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
}, (t) => [index("email_delivery_attempts_outbox_idx").on(t.outboxId, t.createdAt)]);

export const trialLedger = pgTable("trial_ledger", {
  id: uuid("id").primaryKey().defaultRandom(),
  // Retain the eligibility record after account deletion so deleting and
  // recreating an account cannot mint a fresh trial.
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  orgId: uuid("org_id").references(() => orgs.id, { onDelete: "set null" }),
  emailNormalized: text("email_normalized").notNull().unique(),
  /** Alias-folded key used ONLY for trial eligibility (never for identity). */
  abuseKey: text("abuse_key"),
  stripeAccountId: text("stripe_account_id").unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("trial_ledger_abuse_key_idx").on(t.abuseKey)]);


/** Outbound webhook endpoints (Growth+). Secrets are AES-GCM encrypted. */
export const webhookEndpoints = pgTable("webhook_endpoints", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  url: text("url").notNull(),
  secretEncrypted: text("secret_encrypted").notNull(),
  events: jsonb("events").$type<string[]>().notNull().default([]),
  enabled: boolean("enabled").notNull().default(true),
  lastDeliveryAt: timestamp("last_delivery_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("webhook_endpoints_org_idx").on(t.orgId)]);

/** Durable delivery queue with retry bookkeeping. */
export const webhookDeliveries = pgTable("webhook_deliveries", {
  id: uuid("id").primaryKey().defaultRandom(),
  endpointId: uuid("endpoint_id").notNull().references(() => webhookEndpoints.id, { onDelete: "cascade" }),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  eventType: text("event_type").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  status: text("status").notNull().default("pending"), // pending | delivered | failed
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
}, (t) => [
  index("webhook_deliveries_pending_idx").on(t.status, t.nextAttemptAt),
  index("webhook_deliveries_endpoint_idx").on(t.endpointId),
]);




/* ---------- V2.1 · legal acceptance & authorization ledgers (migration 0012) ---------- */

/** Versioned legal document registry (content hashes are computed at runtime). */
export const legalDocs = pgTable("legal_docs", {
  docType: text("doc_type").notNull(), // terms | privacy | dpa | aup | refund
  lang: text("lang").notNull(), // en | zh
  version: text("version").notNull(),
  contentSha256: text("content_sha256").notNull(),
  changeClass: text("change_class").notNull().default("initial"), // initial | editorial | clarifying | material_adverse
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.docType, t.lang, t.version] })]);

/** A coherent set of five document versions; gates read this single row. */
export const legalSets = pgTable("legal_sets", {
  version: text("version").primaryKey(),
  termsVersion: text("terms_version").notNull(),
  privacyVersion: text("privacy_version").notNull(),
  dpaVersion: text("dpa_version").notNull(),
  aupVersion: text("aup_version").notNull(),
  refundVersion: text("refund_version").notNull(),
  requiresReacceptance: boolean("requires_reacceptance").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One row per user per legal set: contract acceptance and privacy acknowledgement are separate fields. */
export const userLegalAcceptances = pgTable("user_legal_acceptances", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  legalSetVersion: text("legal_set_version").notNull().references(() => legalSets.version),
  termsAcceptedAt: timestamp("terms_accepted_at", { withTimezone: true }).notNull(),
  privacyAcknowledgedAt: timestamp("privacy_acknowledged_at", { withTimezone: true }).notNull(),
  method: text("method").notNull(), // email_signup | google_signup | gate
  locale: text("locale").notNull().default("en"),
  docHashes: jsonb("doc_hashes").$type<Record<string, unknown>>().notNull().default({}),
  ipHash: text("ip_hash"),
  uaHash: text("ua_hash"),
  ticketId: text("ticket_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("user_legal_acceptances_user_set_uq").on(t.userId, t.legalSetVersion)]);

/** Audit trail for Stripe connection lifecycle (connect/rotate/reconnect/disconnect). */
export const stripeAuthorizations = pgTable("stripe_authorizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  connectionId: uuid("connection_id").references(() => stripeConnections.id, { onDelete: "set null" }),
  event: text("event").notNull(), // connect | rotate | reconnect | disconnect
  keyLast4: text("key_last4"),
  statementVersion: text("statement_version"),
  legalSetVersion: text("legal_set_version"),
  stepUpAt: timestamp("step_up_at", { withTimezone: true }),
  ipHash: text("ip_hash"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  revokedBy: uuid("revoked_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("stripe_authorizations_org_idx").on(t.orgId, t.createdAt)]);

/** Per-category auto-send authorization with immutable scope snapshot. */
export const automationAuthorizations = pgTable("automation_authorizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
  category: failureCategoryEnum("category").notNull(),
  snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
  templateSnapshot: jsonb("template_snapshot").$type<Record<string, unknown>>().notNull().default({}),
  snapshotSha256: text("snapshot_sha256").notNull(),
  status: text("status").notNull().default("active"), // active | suspended | revoked | superseded
  suspendReason: text("suspend_reason"),
  stepUpAt: timestamp("step_up_at", { withTimezone: true }),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  revokedBy: uuid("revoked_by").references(() => users.id, { onDelete: "set null" }),
}, (t) => [
  index("automation_authorizations_org_idx").on(t.orgId, t.category, t.createdAt),
]);

/** Self-hosted visit analytics (admin panel only). One row per pageview; visits dedupe by 30-min session window. */
export const siteVisits = pgTable("site_visits", {
  id: uuid("id").primaryKey().defaultRandom(),
  visitorId: text("visitor_id").notNull(),
  visitSessionId: text("visit_session_id").notNull(),
  path: text("path").notNull(),
  referrerDomain: text("referrer_domain"),
  referrerClass: text("referrer_class").notNull().default("other"),
  country: text("country"),
  ipHash: text("ip_hash"),
  uaHash: text("ua_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("site_visits_created_idx").on(t.createdAt),
  index("site_visits_session_idx").on(t.visitSessionId),
  index("site_visits_visitor_idx").on(t.visitorId),
]);
