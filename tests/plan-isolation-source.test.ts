import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (relative: string) => fs.readFileSync(path.join(process.cwd(), relative), "utf8");

describe("subscription and admin isolation guards", () => {
  it("protects the admin billing row from self-serve checkout and local mock changes", () => {
    const actions = read("src/app/actions.ts");
    const checkout = read("src/lib/billing/checkout.ts");
    expect(actions).toContain("isProtectedAdminPlan(currentUser.user.role)");
    expect(checkout).toContain("isProtectedAdminPlan");
    const deleteAction = actions.slice(
      actions.indexOf("export async function deleteAccountAction"),
      actions.indexOf("const SIGNUP_TICKET_COOKIE"),
    );
    expect(deleteAction).toContain("isProtectedAdminPlan(current.user.role)");
  });

  it("protects the admin billing row from provider webhook mutations", () => {
    const events = read("src/lib/billing/creem-events.ts");
    const stripeEvents = read("src/lib/stripe/events.ts");
    expect(events).toContain("isProtectedAdminPlan");
    expect(events).toContain("admin_plan_protected");
    expect(stripeEvents).toContain("isProtectedAdminPlan");
    expect(stripeEvents).toContain("admin_plan_protected");
  });

  it("enforces Stripe account capacity inside the OAuth callback", () => {
    const callback = read("src/app/api/stripe/oauth/callback/route.ts");
    expect(callback).toContain("canAddStripeConnection");
    expect(callback).toContain("pg_advisory_xact_lock");
  });
});
