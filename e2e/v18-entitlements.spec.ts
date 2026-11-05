import { expect, test } from "@playwright/test";

/**
 * V1.8 entitlement surfacing: Growth must show capabilities Starter cannot do,
 * and the billing page must expose the soft-quota state.
 */

test("pricing lists the Growth-only capabilities", async ({ page }) => {
  await page.goto("/pricing");
  const body = page.locator("body");
  await expect(body).toContainText(/Segment conditions/i);
  await expect(body).toContainText(/Stripe accounts/i);
  await expect(body).toContainText(/Slack notifications/i);
  await expect(body).toContainText(/Report export/i);
  await expect(body).not.toContainText(/4 per category/i);
});

test("pricing keeps the core workflow on every paid tier", async ({ page }) => {
  await page.goto("/pricing");
  const body = page.locator("body");
  await expect(body).toContainText(/Approval queue/i);
  await expect(body).toContainText(/CSV export/i);
  await expect(body).toContainText(/Gradual auto-send delegation/i);
});

test.describe("billing workspace", () => {
  test.use({ storageState: "e2e/.auth/demo.json" });

  test("shows the invoice-volume quota card", async ({ page }) => {
    await page.goto("/dashboard/billing");
    await expect(page.getByText(/Invoice volume this period/i)).toBeVisible();
  });

  test("demo (Growth-level) can create a shareable report", async ({ page }) => {
    await page.goto("/dashboard/billing");
    await expect(page.getByRole("button", { name: /shareable report link/i })).toBeVisible();
  });
});
