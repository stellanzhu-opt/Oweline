import { expect, test } from "@playwright/test";

test.describe("subscription feature gates", () => {
  test.use({ storageState: "e2e/.auth/demo.json" });

  test("Starter sees locked features and receives an upgrade prompt", async ({ page }) => {
    const switchPlan = async (tier: "starter" | "growth") => {
      await page.goto("/dashboard/billing");
      const form = page.locator(`form:has(input[name="tier"][value="${tier}"])`);
      await form.getByRole("button").click();
      await page.waitForURL(/\/dashboard\/billing\?(success|changed)=1/);
    };

    try {
      await switchPlan("starter");
      await page.goto("/dashboard/settings/email");
      const gate = page.locator("[data-upgrade-gate]").first();
      await expect(gate).toBeVisible();
      await gate.getByRole("button", { name: /View upgrade options|查看解锁条件/ }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText(/Growth/);
    } finally {
      await switchPlan("growth");
    }
  });
});
