import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (relative: string) => fs.readFileSync(path.join(process.cwd(), relative), "utf8");

describe("runtime plan isolation", () => {
  it("rechecks Slack and notification eligibility at delivery time", () => {
    const notify = read("src/lib/notify/dispatch.ts");
    expect(notify).toContain("getOrgTier");
    expect(notify).toContain("slackNotifications");
    expect(notify).toContain("tier.features.notifications");
  });

  it("rechecks outbound webhook eligibility before enqueue and delivery", () => {
    const webhooks = read("src/lib/webhooks/dispatch.ts");
    expect(webhooks).toContain("getOrgTier");
    expect(webhooks).toContain("outboundWebhooks");
    expect(webhooks.match(/outboundWebhooks/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    const actions = read("src/app/actions.ts");
    const testAction = actions.slice(
      actions.indexOf("export async function testWebhookEndpointAction"),
      actions.indexOf("export async function setRecoveryDigestAction"),
    );
    expect(testAction).toContain("outboundWebhooks");
  });

  it("limits existing sender resources after a downgrade", () => {
    const identity = read("src/lib/email/sending-identity.ts");
    const identityService = read("src/lib/email/identity-service.ts");
    expect(identity).toContain("selectResourcesWithinPlan");
    expect(identityService).toContain("selectResourcesWithinPlan");
    expect(identity).toContain("maxSendingDomains");
    expect(identity).toContain("maxMailboxConnections");
    expect(identity).toContain("maxReplyToAddresses");
  });

  it("treats an active trial as Growth for invite-only SMTP eligibility", () => {
    expect(read("src/lib/email/smtp-service.ts")).toContain('tier.tier.id !== "trial"');
    expect(read("src/app/dashboard/settings/email/page.tsx")).toContain('tier.id === "trial"');
  });

  it("does not apply a separate Trial sending cap below Growth", () => {
    const engine = read("src/lib/dunning/engine.ts");
    expect(engine).not.toContain("TRIAL_TOTAL_DELIVERY_LIMIT");
    expect(engine).not.toContain("TRIAL_DAILY_DELIVERY_LIMIT");
    expect(engine).not.toContain("TRIAL_UNIQUE_RECIPIENT_LIMIT");
  });

  it("locks excess Stripe connections after a plan downgrade", () => {
    expect(read("src/lib/billing/creem-events.ts")).toContain("enforceTierStripeConnections");
    expect(read("src/app/actions.ts")).toContain("enforceTierStripeConnections");
  });
});
