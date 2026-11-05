import { expect, test } from "@playwright/test";

/**
 * Runs once per test run. Logging in here (instead of in every test) keeps the
 * login rate limiter from tripping, which is production behaviour we want to
 * keep intact.
 */
test("authenticate the demo workspace", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "One-click demo login" }).click();
  await page.waitForURL(/\/dashboard/);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await page.context().storageState({ path: "e2e/.auth/demo.json" });
});
