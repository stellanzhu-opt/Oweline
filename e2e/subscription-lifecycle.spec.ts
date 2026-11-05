import { expect, test } from "@playwright/test";

/**
 * The subscription menu has to explain itself: when a change takes effect,
 * what it costs, and how to undo it. These checks walk the real page.
 */
test.describe("subscription lifecycle", () => {
  test.use({ storageState: "e2e/.auth/demo.json" });

  const switchTier = async (page: import("@playwright/test").Page, tier: "starter" | "growth") => {
    await page.goto("/dashboard/billing");
    const form = page.locator(`form:has(input[name="tier"][value="${tier}"])`).last();
    const button = form.getByRole("button");
    // The card of the current plan has no button to press.
    if (await button.isDisabled()) return;
    await button.click();
    await page.waitForURL(/\/dashboard\/billing\?(success|changed)=1/);
  };

  const clearScheduledChange = async (page: import("@playwright/test").Page) => {
    const cancel = page.getByRole("button", { name: /Cancel this change|撤销这次变更/ });
    if ((await cancel.count()) === 0) return;
    await cancel.click();
    await page.waitForURL(/\/dashboard\/billing\?changed=1/);
  };

  test("the billing page explains the current subscription", async ({ page }) => {
    await switchTier(page, "growth");
    await page.goto("/dashboard/billing");
    await expect(page.getByRole("heading", { name: /Billing|订阅/ }).first()).toBeVisible();
    // The eight modules of the subscription menu.
    await expect(page.getByText(/Your subscription|你的订阅/).first()).toBeVisible();
    await expect(page.getByText(/Usage and limits|用量与额度/).first()).toBeVisible();
    await expect(page.getByText(/Change your plan|更改套餐/).first()).toBeVisible();
    await expect(page.getByText(/Change history|变更历史/).first()).toBeVisible();
    await expect(page.getByText(/Billing history|账单凭据/).first()).toBeVisible();
  });

  test("the full change rules are one click away", async ({ page }) => {
    await page.goto("/dashboard/billing");
    await page.getByRole("button", { name: /See the full change rules|查看完整变更规则/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(/Same cycle, higher tier|同周期升档/);
    await expect(dialog).toContainText(/Same cycle, lower tier|同周期降档/);
    await expect(dialog).toContainText(/billing cycle change|计费周期变更/);
    await expect(dialog).toContainText(/Trial to paid|试用转付费/);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("an upgrade shows the estimate and keeps the period end", async ({ page }) => {
    await switchTier(page, "starter");
    await page.goto("/dashboard/billing");
    await page.getByRole("button", { name: /Upgrade and pay the difference|升级并补差价/ }).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    // The breakdown, the tax disclaimer and the period statement.
    await expect(dialog).toContainText(/Estimated adjustment|预计本次调整金额/);
    await expect(dialog).toContainText(/Unused|Unused|未用的/);
    await expect(dialog).toContainText(/Creem calculates the final amount|最终金额由 Creem 计算/);
    await expect(dialog).toContainText(/still ends on|仍于/);
    await expect(dialog).toContainText(/only after the upgrade payment is confirmed|升级款确认成功后/);
    await page.keyboard.press("Escape");
  });

  test("a downgrade is scheduled and lists the resources it touches", async ({ page }) => {
    await switchTier(page, "growth");
    await page.goto("/dashboard/billing");
    await page.getByRole("button", { name: /Schedule for the period end|安排在周期结束时生效/ }).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(/Nothing is charged today|今天不扣款/);
    await expect(dialog).toContainText(/complete one payment to keep access|完成一次付款才能继续使用/);
    await expect(dialog).toContainText(/Resources that will be paused|将被暂停的资源/);
    await page.keyboard.press("Escape");
  });

  test("a scheduled change can be cancelled", async ({ page }) => {
    await switchTier(page, "growth");
    await page.goto("/dashboard/billing");
    await clearScheduledChange(page);
    await page.getByRole("button", { name: /Schedule for the period end|安排在周期结束时生效/ }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: /Schedule for the period end|安排在周期结束时生效/ }).click();
    await page.waitForURL(/\/dashboard\/billing\?changed=1/);
    await expect(page.getByText(/Scheduled change|已预约的变更/).first()).toBeVisible();
    const cancel = page.getByRole("button", { name: /Cancel this change|撤销这次变更/ });
    await expect(cancel).toBeVisible();
    await cancel.click();
    await page.waitForURL(/\/dashboard\/billing\?changed=1/);
    await expect(page.getByText(/Scheduled change|已预约的变更/)).toHaveCount(0);
  });
});
