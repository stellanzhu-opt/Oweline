import { expect, test } from "@playwright/test";

/**
 * Pricing cycles: quarterly is the default centre option, switching updates
 * every price from the catalog, and the chosen intent travels into signup.
 */

test.describe("pricing cycles", () => {
  test("defaults to quarterly billing", async ({ page }) => {
    await page.goto("/pricing");
    await expect(page.getByRole("radio", { name: /Quarterly/i })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("radio", { name: /Annual/i })).toHaveAttribute("aria-checked", "false");
    await expect(page.getByText("$44").first()).toBeVisible();
    await expect(page.getByText(/Billed \$132 every 3 months/i).first()).toBeVisible();
  });

  test("switching to annual shows per-month price, savings and billed amount", async ({ page }) => {
    await page.goto("/pricing");
    await page.getByRole("radio", { name: /Annual/i }).click();
    await expect(page.getByRole("radio", { name: /Annual/i })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText("$39").first()).toBeVisible();
    await expect(page.getByText("$95").first()).toBeVisible();
    await expect(page.getByText(/Billed \$468 once a year/i).first()).toBeVisible();
    await expect(page.getByText(/Billed \$1,140 once a year/i).first()).toBeVisible();
    await expect(page.getByText(/Save 20%/i).first()).toBeVisible();
    await expect(page.getByText(/About 2.4 months free/i).first()).toBeVisible();
  });

  test("switching to monthly hides discount copy", async ({ page }) => {
    await page.goto("/pricing");
    await page.getByRole("radio", { name: /Monthly/i }).click();
    await expect(page.getByText("$49").first()).toBeVisible();
    await expect(page.getByText("$119").first()).toBeVisible();
    await expect(page.getByText(/Billed \$132 every 3 months/i)).toHaveCount(0);
  });

  test("trial CTA carries plan and cycle intent", async ({ page }) => {
    await page.goto("/pricing");
    const href = await page.getByRole("link", { name: /Start 14-day trial/i }).first().getAttribute("href");
    expect(href).toContain("plan=starter");
    expect(href).toContain("cycle=quarter");

    await page.getByRole("radio", { name: /Annual/i }).click();
    const annualHref = await page.getByRole("link", { name: /Start 14-day trial/i }).first().getAttribute("href");
    expect(annualHref).toContain("cycle=year");
  });

  test("signup accepts the intent without trusting unknown values", async ({ page }) => {
    const okResponse = await page.goto("/signup?plan=growth&cycle=year");
    expect(okResponse?.status()).toBe(200);
    const emailSignupForm = page.locator("form").filter({ has: page.locator('input[name="email"]') });
    await expect(emailSignupForm.locator('input[name="intentPlan"]')).toHaveValue("growth");
    await expect(emailSignupForm.locator('input[name="intentCycle"]')).toHaveValue("year");

    await page.goto("/signup?plan=enterprise&cycle=weekly");
    await expect(page.locator('input[name="intentPlan"]')).toHaveCount(0);
    await expect(page.locator('input[name="intentCycle"]')).toHaveCount(0);
  });
});

test.describe("billing page cycles", () => {
  test.use({ storageState: "e2e/.auth/demo.json" });

  test("offers three cycles and defaults to quarterly", async ({ page }) => {
    await page.goto("/dashboard/billing");
    await expect(page.getByRole("radio", { name: /Quarterly/i })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("radio", { name: /Monthly/i })).toBeVisible();
    await expect(page.getByRole("radio", { name: /Annual/i })).toBeVisible();
  });

  test("selecting annual re-quotes the plans", async ({ page }) => {
    await page.goto("/dashboard/billing?cycle=year");
    await expect(page.getByRole("radio", { name: /Annual/i })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText(/Billed \$468 once a year/i).first()).toBeVisible();
  });

  test("an invalid cycle falls back to quarterly", async ({ page }) => {
    await page.goto("/dashboard/billing?cycle=weekly");
    await expect(page.getByRole("radio", { name: /Quarterly/i })).toHaveAttribute("aria-checked", "true");
  });

  test("plan forms submit the validated enum values", async ({ page }) => {
    await page.goto("/dashboard/billing?cycle=quarter");
    const cycleInput = page.locator('input[name="cycle"]').first();
    await expect(cycleInput).toHaveValue("quarter");
    const tierInput = page.locator('input[name="tier"]').first();
    await expect(tierInput).toHaveValue("starter");
  });
});
