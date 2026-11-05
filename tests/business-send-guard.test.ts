import { afterEach, describe, expect, it } from "vitest";
import { sendEmail } from "@/lib/email/send";
import { runDunningCycle } from "@/lib/dunning/engine";
import { runWeeklyDigests } from "@/lib/reports/weekly-digest";
import { deliverPendingWebhooks } from "@/lib/webhooks/dispatch";
import { notifyOrg } from "@/lib/notify/dispatch";
import { BUSINESS_SENDING_DISABLED } from "@/lib/ops-switches";

const original = process.env.BUSINESS_SEND_ENABLED;

afterEach(() => {
  if (original === undefined) delete process.env.BUSINESS_SEND_ENABLED;
  else process.env.BUSINESS_SEND_ENABLED = original;
});

describe("business send kill switch", () => {
  it("blocks the central email sender before any provider or database work", async () => {
    process.env.BUSINESS_SEND_ENABLED = "false";
    const result = await sendEmail({
      orgId: "00000000-0000-4000-8000-000000000000",
      to: "customer@example.com",
      subject: "blocked",
      html: "<p>blocked</p>",
    });
    expect(result.status).toBe("skipped");
    expect(result.reason).toBe(BUSINESS_SENDING_DISABLED);
  });

  it("short-circuits dunning, digests, outbound webhooks and notifications", async () => {
    process.env.BUSINESS_SEND_ENABLED = "false";
    const dunning = await runDunningCycle();
    expect(dunning.eventsSent).toBe(0);
    expect(dunning.eventsCreated).toBe(0);
    expect(await runWeeklyDigests()).toMatchObject({ sent: 0, reason: BUSINESS_SENDING_DISABLED });
    expect(await deliverPendingWebhooks()).toMatchObject({ attempted: 0, reason: BUSINESS_SENDING_DISABLED });
    expect(await notifyOrg("00000000-0000-4000-8000-000000000000", "title", "body")).toMatchObject({
      attempted: 0,
      reason: BUSINESS_SENDING_DISABLED,
    });
  });
});
