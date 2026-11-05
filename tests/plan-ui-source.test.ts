import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (relative: string) => fs.readFileSync(path.join(process.cwd(), relative), "utf8");

describe("plan-gated feature visibility", () => {
  it("shows locked features with an upgrade gate instead of hiding them", () => {
    expect(read("src/app/dashboard/settings/connections/page.tsx")).toContain("UpgradeGate");
    expect(read("src/app/dashboard/settings/email/page.tsx")).toContain("UpgradeGate");
    expect(read("src/app/dashboard/rules/page.tsx")).toContain("UpgradeGate");
    expect(read("src/app/dashboard/settings/page.tsx")).toContain("UpgradeGate");
    expect(read("src/app/dashboard/billing/page.tsx")).toContain("UpgradeGate");
  });

  it("keeps outbound webhooks visible when the plan is locked", () => {
    expect(read("src/app/dashboard/settings/connections/page.tsx")).not.toContain("{tier?.outboundWebhooks && (");
  });

  it("keeps per-Stripe sender overrides visible when the plan is locked", () => {
    const page = read("src/app/dashboard/settings/email/page.tsx");
    expect(page).not.toContain("{tier.customSendingDomain && activeConnections.length > 0 && (");
  });
});
