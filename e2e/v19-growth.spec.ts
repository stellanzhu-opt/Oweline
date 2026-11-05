import { expect, test } from "@playwright/test";

/** V1.9 surfaces: pre-due reminders, weekly digest, outbound webhooks. */

test.describe("workspace", () => {
  test.use({ storageState: "e2e/.auth/demo.json" });

  test("rules page offers pre-due reminders", async ({ page }) => {
    const response = await page.goto("/dashboard/rules");
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("button", { name: /Add default pre-due reminders/i })).toBeVisible();
    await expect(page.getByRole("option", { name: /Before the due date/i })).toHaveCount(1);
  });

  test("settings exposes the weekly digest controls", async ({ page }) => {
    await page.goto("/dashboard/settings");
    await expect(page.getByText(/Weekly recovery digest/i).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Send now/i })).toBeVisible();
  });

  test("settings exposes outbound webhooks for Growth-level accounts", async ({ page }) => {
    await page.goto("/dashboard/settings/connections");
    await expect(page.getByText(/Outbound webhooks/i).first()).toBeVisible();
    await expect(page.locator("#webhook-url")).toBeVisible();
  });

  test("Growth can manage custom sending identities without supplying provider keys", async ({ page }) => {
    await page.goto("/dashboard/settings/email");
    await expect(page.getByRole("heading", { name: "Email & sending" })).toBeVisible();
    await expect(page.getByText(/Custom sending domains/i).first()).toBeVisible();
    await expect(page.getByText(/does not need a mailbox password/i)).toBeVisible();
    await expect(page.locator('input[name="apiKey"]')).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Connected mailboxes" })).toBeVisible();
    await expect(page.getByText(/not strictly send-only and may grant broader mailbox access/i)).toBeVisible();
    await expect(page.getByText(/Google requests only gmail\.send/i)).toBeVisible();
  });

  test("Growth can add, verify and remove a custom sending domain in mock mode", async ({ page }) => {
    const domain = `billing-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.e2e.example`;
    page.on("dialog", (dialog) => dialog.accept());
    await page.goto("/dashboard/settings/email");
    for (let remaining = await page.getByRole("button", { name: "Remove domain" }).count(); remaining > 0; remaining = await page.getByRole("button", { name: "Remove domain" }).count()) {
      await page.getByRole("button", { name: "Remove domain" }).first().click();
      await expect(page.getByRole("button", { name: "Remove domain" })).toHaveCount(remaining - 1);
    }
    try {
      await page.locator("#sending-domain").fill(domain);
      await page.getByRole("button", { name: "Add domain" }).click();
      await expect(page.getByText(domain, { exact: true })).toBeVisible();
      await expect(page.getByText(`_oweline-verify.${domain}`, { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Verify" }).first().click();
      await expect(page.getByText("Verified", { exact: true }).first()).toBeVisible();
    } finally {
      while (await page.getByText(domain, { exact: true }).count() > 0) {
        const remove = page.getByRole("button", { name: "Remove domain" }).first();
        if (await remove.count() === 0) break;
        await remove.click();
      }
    }
    await expect(page.getByText(domain, { exact: true })).toHaveCount(0);
  });

  test("rejects a private webhook URL", async ({ page }) => {
    await page.goto("/dashboard/settings/connections");
    await page.locator("#webhook-url").fill("https://127.0.0.1/hook");
    await page.getByRole("checkbox", { name: /invoice\.paid/i }).check();
    await page.getByRole("button", { name: /Add endpoint/i }).click();
    await expect(page.getByText(/invalid|private|https/i).first()).toBeVisible();
  });
});

