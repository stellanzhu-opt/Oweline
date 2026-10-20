import {
  pgTable,
  pgEnum,
  uuid,
  text,
  integer,
  boolean,
  jsonb,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const failureCategoryEnum = pgEnum("failure_category", [
  "soft",
  "expired",
  "hard",
  "invoice_unpaid",
]);
export const dunningStatusEnum = pgEnum("dunning_status", [
  "pending",
  "awaiting_approval",
  "sent",
  "paused",
  "skipped",
]);
export const planStatusEnum = pgEnum("plan_status", ["active", "canceled", "past_due"]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash"),
  name: text("name"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const accounts = pgTable("accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  type: text("type").notNull(),
  provider: text("provider").notNull(),
  providerAccountId: text("provider_account_id").notNull(),
  refreshToken: text("refresh_token"),
  accessToken: text("access_token"),
  expiresAt: integer("expires_at"),
  tokenType: text("token_type"),
  scope: text("scope"),
  idToken: text("id_token"),
});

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
  ownerUserId: uuid("owner_user_id").notNull(),
  name: text("name").notNull(),
  brandName: text("brand_name").notNull(),
  replyToEmail: text("reply_to_email").notNull(),
  timezone: text("timezone").notNull().default("America/New_York"),
  invoiceVolumeBracket: text("invoice_volume_bracket"),
  invoicingPlatform: text("invoicing_platform"),
  approvalDigestLastSentAt: timestamp("approval_digest_last_sent_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const stripeConnections = pgTable("stripe_connections", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  stripeAccountId: text("stripe_account_id"),
  accessTokenEncrypted: text("access_token_encrypted"),
  scope: text("scope"),
  status: text("status").notNull().default("disconnected"), // active | disconnected
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connectionId: uuid("connection_id").notNull(),
    stripeCustomerId: text("stripe_customer_id"),
    email: text("email").notNull(),
    name: text("name"),
    billingContacts: jsonb("billing_contacts").$type<string[]>().default([]),
  },
  (t) => [uniqueIndex("customers_conn_stripe_uq").on(t.connectionId, t.stripeCustomerId)]
);

export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connectionId: uuid("connection_id").notNull(),
    stripeInvoiceId: text("stripe_invoice_id").notNull().unique(),
    customerId: uuid("customer_id").notNull(),
    amountDue: integer("amount_due").notNull(), // cents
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
  }
);

export const paymentFailures = pgTable("payment_failures", {
  id: uuid("id").primaryKey().defaultRandom(),
  connectionId: uuid("connection_id").notNull(),
  invoiceId: uuid("invoice_id").notNull(),
  declineCode: text("decline_code"),
  failureCategory: failureCategoryEnum("failure_category").notNull(),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  resolution: text("resolution"), // stripe_auto | our_flow
});

export const dunningRules = pgTable(
  "dunning_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id").notNull(),
    category: failureCategoryEnum("category").notNull(),
    offsetDays: integer("offset_days").notNull(),
    tone: text("tone").notNull().default("friendly"), // friendly | firm | final
    recipients: jsonb("recipients").$type<string[]>().notNull().default(["billing"]),
    requireApproval: boolean("require_approval").notNull().default(true),
    enabled: boolean("enabled").notNull().default(true),
  },
  (t) => [uniqueIndex("dunning_rules_uq").on(t.orgId, t.category, t.offsetDays)]
);

export const dunningEvents = pgTable("dunning_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  invoiceId: uuid("invoice_id").notNull(),
  ruleId: uuid("rule_id").notNull(),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull().defaultNow(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  status: dunningStatusEnum("status").notNull().default("pending"),
  emailMessageId: text("email_message_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const suppressionList = pgTable("suppression_list", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  email: text("email").notNull(),
  reason: text("reason").notNull().default("unsubscribed"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const plansBilling = pgTable("plans_billing", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  plan: text("plan").notNull().default("free"), // free | starter | growth | scale
  stripeSubscriptionId: text("stripe_subscription_id"),
  status: planStatusEnum("status"),
  currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
  trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
});

export const auditReports = pgTable("audit_reports", {
  id: uuid("id").primaryKey().defaultRandom(),
  token: text("token").notNull().unique(),
  orgId: uuid("org_id"),
  summaryJson: jsonb("summary_json").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const notificationChannels = pgTable("notification_channels", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  channel: text("channel").notNull(), // email | telegram | slack
  target: text("target").notNull(), // email address or telegram chat id
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const stripeEvents = pgTable("stripe_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: text("event_id").notNull().unique(),
  type: text("type").notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

export const emailOutbox = pgTable("email_outbox", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id"),
  toEmail: text("to_email").notNull(),
  subject: text("subject").notNull(),
  html: text("html").notNull(),
  status: text("status").notNull().default("sent"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});



export const callOutcomes = pgTable("call_outcomes", {
  id: uuid("id").primaryKey().defaultRandom(),
  invoiceId: uuid("invoice_id").notNull(),
  outcome: text("outcome").notNull(), // connected | promised | no_answer
  promisedDate: timestamp("promised_date", { withTimezone: true }),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});