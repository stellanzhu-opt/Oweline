import { describe, expect, it } from "vitest";
import { DEMO_TIER, READ_ONLY_TIER, TIERS, TRIAL_TIER } from "@/lib/plans/gating";

const entitlementSnapshot = (tier: typeof TRIAL_TIER) => ({
  invoiceCapUsd: tier.invoiceCapUsd,
  maxRulesPerCategory: tier.maxRulesPerCategory,
  maxRecipientsPerEmail: tier.maxRecipientsPerEmail,
  maxStripeConnections: tier.maxStripeConnections,
  maxSendingDomains: tier.maxSendingDomains,
  maxReplyToAddresses: tier.maxReplyToAddresses,
  maxMailboxConnections: tier.maxMailboxConnections,
  customSendingDomain: tier.customSendingDomain,
  ruleConditions: tier.ruleConditions,
  slackNotifications: tier.slackNotifications,
  reportExport: tier.reportExport,
  outboundWebhooks: tier.outboundWebhooks,
  features: tier.features,
});

/**
 * Golden matrix. Changing an entitlement must be a deliberate edit here — this
 * is the guard against a stray code change silently giving a tier more rights.
 */
describe("paid tier entitlement matrix", () => {
  const snapshot = (tierId: "starter" | "growth" | "scale") => {
    const tier = TIERS[tierId];
    return {
      invoiceCapUsd: tier.invoiceCapUsd,
      maxRulesPerCategory: tier.maxRulesPerCategory,
      maxRecipientsPerEmail: tier.maxRecipientsPerEmail,
      maxStripeConnections: tier.maxStripeConnections,
      maxSendingDomains: tier.maxSendingDomains,
      maxReplyToAddresses: tier.maxReplyToAddresses,
      maxMailboxConnections: tier.maxMailboxConnections,
      customSendingDomain: tier.customSendingDomain,
      ruleConditions: tier.ruleConditions,
      slackNotifications: tier.slackNotifications,
      reportExport: tier.reportExport,
      outboundWebhooks: tier.outboundWebhooks,
      features: tier.features,
    };
  };

  it("starter", () => {
    expect(snapshot("starter")).toEqual({
      invoiceCapUsd: 40_000,
      maxRulesPerCategory: 8,
      maxRecipientsPerEmail: 3,
      maxStripeConnections: 1,
      maxSendingDomains: 0,
      maxReplyToAddresses: 1,
      maxMailboxConnections: 0,
      customSendingDomain: false,
      ruleConditions: false,
      slackNotifications: false,
      reportExport: false,
      outboundWebhooks: false,
      features: {
        dashboards: true, stripeConnection: true, approvals: true, csvExport: true,
        customRules: true, notifications: true, gradualDelegation: true, dataImport: true,
      },
    });
  });

  it("growth", () => {
    expect(snapshot("growth")).toEqual({
      invoiceCapUsd: 200_000,
      maxRulesPerCategory: 8,
      maxRecipientsPerEmail: 10,
      maxStripeConnections: 3,
      maxSendingDomains: 1,
      maxReplyToAddresses: 3,
      maxMailboxConnections: 1,
      customSendingDomain: true,
      ruleConditions: true,
      slackNotifications: true,
      reportExport: true,
      outboundWebhooks: true,
      features: {
        dashboards: true, stripeConnection: true, approvals: true, csvExport: true,
        customRules: true, notifications: true, gradualDelegation: true, dataImport: true,
      },
    });
  });

  it("scale", () => {
    expect(snapshot("scale")).toEqual({
      invoiceCapUsd: Number.POSITIVE_INFINITY,
      maxRulesPerCategory: 8,
      maxRecipientsPerEmail: 20,
      maxStripeConnections: 10,
      maxSendingDomains: 3,
      maxReplyToAddresses: 10,
      maxMailboxConnections: 3,
      customSendingDomain: true,
      ruleConditions: true,
      slackNotifications: true,
      reportExport: true,
      outboundWebhooks: true,
      features: {
        dashboards: true, stripeConnection: true, approvals: true, csvExport: true,
        customRules: true, notifications: true, gradualDelegation: true, dataImport: true,
      },
    });
  });
});

describe("trial and read-only", () => {
  it("trial uses the complete Growth entitlement set", () => {
    expect(entitlementSnapshot(TRIAL_TIER)).toEqual(entitlementSnapshot(TIERS.growth));
    expect(TRIAL_TIER.invoiceCapUsd).toBe(TIERS.growth.invoiceCapUsd);
  });

  it("read-only keeps dashboards and nothing else", () => {
    expect(READ_ONLY_TIER.features.dashboards).toBe(true);
    expect(READ_ONLY_TIER.features.approvals).toBe(false);
    expect(READ_ONLY_TIER.maxRecipientsPerEmail).toBe(0);
    expect(READ_ONLY_TIER.maxStripeConnections).toBe(0);
    expect(READ_ONLY_TIER.maxSendingDomains).toBe(0);
    expect(READ_ONLY_TIER.maxReplyToAddresses).toBe(0);
    expect(READ_ONLY_TIER.maxMailboxConnections).toBe(0);
    expect(READ_ONLY_TIER.customSendingDomain).toBe(false);
    expect(READ_ONLY_TIER.ruleConditions).toBe(false);
  });

  it("demo keeps the full Growth feature set for local review", () => {
    expect(DEMO_TIER.maxStripeConnections).toBe(3);
    expect(DEMO_TIER.maxSendingDomains).toBe(1);
    expect(DEMO_TIER.maxReplyToAddresses).toBe(3);
    expect(DEMO_TIER.maxMailboxConnections).toBe(1);
    expect(DEMO_TIER.ruleConditions).toBe(true);
    expect(DEMO_TIER.reportExport).toBe(true);
  });
});

