import { expect, test } from "@playwright/test";

/**
 * V2.0 auth UI and local mail-security checks.
 *
 * Automated tests intentionally cannot read OTPs or reset tokens from the dev
 * mail API. Full code verification is covered by unit tests, while live mail
 * delivery is manually validated with the dedicated Resend identity.
 */

test("signup requests a code without exposing it through the dev mail API", async ({ page }) => {
  const email = `e2e+${Date.now()}@example.com`;

  await page.goto("/signup");
  await page.locator("#email").fill(email);
  await page.getByRole("button", { name: /Send verification code/i }).click();
  await page.waitForURL(/\/signup\/verify/);

  await expect(page.locator("#code")).toBeVisible();
  await expect(page.getByRole("button", { name: /Verify/i })).toBeVisible();

  const payload = await page.evaluate(async () => (await fetch("/api/dev/system-mail")).json());
  const message = (payload.messages ?? []).find(
    (item: { template?: string }) => item.template === "signup_code",
  );
  expect(message).toBeTruthy();
  expect(message).not.toHaveProperty("text");
  expect(message).not.toHaveProperty("html");
  expect(message).not.toHaveProperty("subject");
  expect(message).not.toHaveProperty("links");
  expect(JSON.stringify(payload)).not.toMatch(/\b\d{6}\b/);
});

test("login page exposes password and email-code paths with a visible signup link", async ({ page }) => {
  await page.goto("/login");
  await expect(page.locator("#email")).toBeVisible();
  await expect(page.locator("#password")).toBeVisible();
  await expect(page.getByRole("link", { name: /Email me a code instead/i })).toBeVisible();
  await expect(page.getByRole("link", { name: /Create an account/i })).toBeVisible();
});
