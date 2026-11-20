import { expect, test } from "@playwright/test";

/**
 * Critical-path E2E. Runs against a local mock-mode server with the seeded demo
 * account. Demo-workspace tests reuse a session created by auth.setup.ts so the
 * login rate limiter is exercised once, not once per test.
 */

test.describe("public surface", () => {
  test("landing page renders in English by default", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  });

  test("login page exposes credential and demo sign-in", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByText("Sign in to Oweline")).toBeVisible();
    await expect(page.locator("#email")).toBeVisible();
    await expect(page.getByRole("button", { name: "One-click demo login" })).toBeVisible();
  });

  test("dashboard redirects anonymous visitors to login", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });

  test("audit page is publicly reachable", async ({ page }) => {
    const response = await page.goto("/audit");
    expect(response?.status()).toBe(200);
    await page.locator('a[href="/audit/report/demo"]').click();
    await expect(page.getByText("Demo report · sample data")).toBeVisible();
  });

  test("language switch flips the document language", async ({ page, context }) => {
    await page.goto("/login");
    const zh = page.getByRole("button", { name: /中文|简体/ }).first();
    if (await zh.count()) {
      await zh.click();
      await page.waitForLoadState("domcontentloaded");
      const cookies = await context.cookies();
      expect(cookies.some((c) => c.name === "cr_lang" && c.value === "zh")).toBe(true);
    }
  });
});

test.describe("demo workspace", () => {
  test.use({ storageState: "e2e/.auth/demo.json" });

  test("profile saves a display name and links to account security", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dashboard/settings/profile");
    const name = page.getByLabel("Display name");
    const original = await name.inputValue();
    await expect(page.getByTestId("profile-email")).toBeVisible();
    await name.fill("Test account display name");
    await page.getByRole("button", { name: "Save display name" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Profile saved." })).toBeVisible();
    await page.reload();
    await expect(name).toHaveValue("Test account display name");
    await name.fill(original);
    await page.getByRole("button", { name: "Save display name" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Profile saved." })).toBeVisible();
    await page.getByRole("navigation", { name: "Settings navigation" })
      .getByRole("link", { name: "Account security", exact: true }).click();
    await expect(page.getByRole("button", { name: /update password|set password/i })).toBeVisible();
  });

  test("dashboard renders recovery metrics", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  });

  test("invoices page renders without a server error", async ({ page }) => {
    const response = await page.goto("/dashboard/invoices");
    expect(response?.status()).toBe(200);
  });

  test("billing page names all three plans", async ({ page }) => {
    await page.goto("/dashboard/billing");
    const body = page.locator("body");
    await expect(body).toContainText(/Starter/i);
    await expect(body).toContainText(/Growth/i);
    await expect(body).toContainText(/Scale/i);
  });

  test("settings exposes the BYO-Key connect form and tenant webhook URL", async ({ page }) => {
    await page.goto("/dashboard/settings/connections");
    await expect(page.getByRole("heading", { name: "Connect your Stripe account" })).toBeVisible();
    await expect(page.locator("#byo-api-key")).toBeVisible();
    await expect(page.locator("#byo-webhook-secret")).toBeVisible();
    await expect(page.getByText(/\/api\/webhooks\/stripe\/connect\//).first()).toBeVisible();
  });

  test("settings rejects a full secret key before any network call", async ({ page }) => {
    await page.goto("/dashboard/settings/connections");
    await page.locator("#byo-api-key").fill("sk_live_" + "a".repeat(40));
    await page.getByRole("button", { name: "Connect Stripe account" }).click();
    await expect(page.getByText(/secret keys/i)).toBeVisible();
  });

  test("outbox page is reachable", async ({ page }) => {
    const response = await page.goto("/dashboard/outbox");
    expect(response?.status()).toBe(200);
  });
});

test.describe("mobile layout", () => {
  test("hero recovery preview keeps its columns apart on a narrow viewport", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    const layout = await page.evaluate(() => {
      const findValue = (value: string) =>
        [...document.querySelectorAll("p")].find((node) => node.textContent?.trim() === value);
      const boxes = ["$48,250", "$31,400", "$12,880"].map((value) => {
        const node = findValue(value);
        if (!node) return null;
        const rect = node.getBoundingClientRect();
        return {
          left: rect.left,
          right: rect.right,
          clientWidth: node.clientWidth,
          scrollWidth: node.scrollWidth,
        };
      });
      return { boxes, scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth };
    });

    expect(layout.scrollWidth).toBeLessThanOrEqual(layout.innerWidth + 1);
    for (const box of layout.boxes) expect(box).not.toBeNull();
    // The original bug squeezed the content column to ~200px, so each KPI
    // value overflowed its card and ran into the next one.
    for (const box of layout.boxes) {
      expect(box!.scrollWidth).toBeLessThanOrEqual(box!.clientWidth + 1);
    }
    for (let i = 1; i < layout.boxes.length; i += 1) {
      expect(layout.boxes[i - 1]!.right).toBeLessThanOrEqual(layout.boxes[i]!.left);
    }
  });
});

test.describe("default theme", () => {
  test("login renders dark by default regardless of the OS color scheme", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/login");
    await expect(page.locator("html")).toHaveClass(/dark/);
    const rgb = await page.evaluate(() =>
      getComputedStyle(document.body).backgroundColor.match(/\d+/g)?.map(Number) ?? [],
    );
    expect(rgb.length).toBeGreaterThanOrEqual(3);
    expect(rgb[0] + rgb[1] + rgb[2]).toBeLessThan(300);
  });

  test("explicit light selection stays light", async ({ page }) => {
    await page.addInitScript(() => {
      try {
        localStorage.setItem("cr-theme", "light");
      } catch {
        // Ignore storage failures; the assertion below will surface a regression.
      }
    });
    await page.goto("/login");
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    const rgb = await page.evaluate(() =>
      getComputedStyle(document.body).backgroundColor.match(/\d+/g)?.map(Number) ?? [],
    );
    expect(rgb.length).toBeGreaterThanOrEqual(3);
    expect(rgb[0] + rgb[1] + rgb[2]).toBeGreaterThan(600);
  });
});
