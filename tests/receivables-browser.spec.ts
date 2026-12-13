import { expect, test } from "@playwright/test";

test("keeps the homepage and sample workspace usable across desktop and mobile widths", async ({ page }) => {
  await page.goto("/");
  for (const [width, height] of [[360, 800], [375, 812], [390, 844], [430, 932], [768, 1024], [1024, 768], [1440, 900], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    await expect(page.getByRole("heading", { level: 1 })).toContainText("A clear next step for every overdue Stripe invoice");
    await expect(page.getByText("Sample Data", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await expect(page.getByRole("link", { name: "Start with read-only Stripe" })).toHaveAttribute("href", "/signup");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open menu" }).press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Open menu" })).toBeFocused();
  await page.getByRole("link", { name: "Explore the product demo" }).first().click();
  await expect(page).toHaveURL(/\/audit\/demo$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Receivables workbench demo");
  await expect(page.getByText("Sample Data", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Juniper Systems/ }).click();
  await page.getByRole("button", { name: "Verify sample transfer" }).click();
  await expect(page.getByText(/invoice balance is still pending reconciliation/)).toBeVisible();
});

test("shows deterministic Copilot diagnosis and customer context without a model", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "One-click demo login" }).click();
  await expect(page).toHaveURL(/\/dashboard\/receivables$/);
  await expect(page.getByRole("region", { name: "Copilot weekly overview" })).toBeVisible();
  await page.locator("tbody a").first().click();
  const diagnosis = page.getByRole("region", { name: "Copilot diagnosis" });
  await expect(diagnosis.getByText("Customer account summary")).toBeVisible();
  await diagnosis.getByText("Diagnosis evidence", { exact: true }).click();
  await expect(diagnosis.getByText(/invoice status/)).toBeVisible();
});

test("saves alert preferences and previews the weekly health report", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "One-click demo login" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto("/dashboard/notifications");
  await expect(page.getByRole("heading", { name: "Internal notifications" })).toBeVisible();
  const tasks = page.getByRole("group", { name: "Tasks" });
  const threshold = page.getByLabel(/Overdue day thresholds/);
  await tasks.getByLabel("Enabled").uncheck();
  await threshold.fill("2,8,15");
  await Promise.all([
    page.waitForResponse((response) => response.request().method() === "POST" && response.url().includes("/dashboard/notifications")),
    page.getByRole("button", { name: "Save alert preferences" }).click(),
  ]);
  await page.reload();
  await expect(page.getByLabel(/Overdue day thresholds/)).toHaveValue("2,8,15");
  await expect(page.getByRole("group", { name: "Tasks" }).getByLabel("Enabled")).not.toBeChecked();
  await page.getByRole("link", { name: "Weekly health report preview" }).click();
  await expect(page.getByRole("heading", { name: "Weekly health report preview" })).toBeVisible();
  await expect(page.getByText(/Due tasks:/).first()).toBeVisible();
});

test("claims, delays, resumes and completes an invoice follow-up", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "One-click demo login" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto("/dashboard/receivables");
  await page.locator("tbody a").first().click();
  const tasks = page.getByRole("region", { name: "Follow-up tasks" });
  await tasks.getByText("Create follow-up task", { exact: true }).click();
  await tasks.getByLabel("Task title").fill("Review signed purchase order");
  const future = new Date(Date.now() + 72 * 3600_000).toISOString().slice(0, 16);
  await tasks.getByLabel(/Due date and time/).fill(future);
  await tasks.getByRole("button", { name: "Create task" }).click();
  const row = tasks.getByRole("article", { name: "Review signed purchase order" });
  await row.getByRole("button", { name: "Claim task" }).click();
  await expect(row.getByText(/Assigned to you/)).toBeVisible();
  await row.getByText("Delay task", { exact: true }).click();
  await row.getByLabel(/Delay until/).fill(future);
  await row.getByRole("button", { name: "Confirm delay" }).click();
  await row.getByRole("button", { name: "Resume task" }).click();
  await expect(row.getByRole("button", { name: "Resume task" })).toHaveCount(0);
  await row.getByRole("button", { name: "Complete task" }).click();
  await expect(row.getByText(/completed/)).toBeVisible();
});

test("keeps the Legacy report when itemized evidence coverage is incomplete", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "One-click demo login" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto("/dashboard/receivables");
  const summary = page.getByRole("region", { name: "Payment evidence" });
  await expect(summary.getByRole("heading")).toHaveText(/Legacy/);
  await expect(summary.getByText(/coverage is incomplete/i)).toBeVisible();
});

test("external evidence stays in reconciliation after verification", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "One-click demo login" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto("/dashboard/receivables");
  await page.locator("tbody a").first().click();
  const detail = page.getByRole("region", { name: "Invoice details" });
  const panel = detail.getByRole("region", { name: "External payments" });
  await panel.getByText("Report external payment", { exact: true }).click();
  await panel.getByLabel(/Amount in currency minor units/).fill("100");
  await panel.getByLabel("Payment date").fill("2026-01-01");
  await panel.getByLabel("Transaction reference").fill("e2e-bank-round05");
  await panel.getByRole("button", { name: "Save external payment" }).click();
  const record = panel.getByRole("article", { name: "e2e-bank-round05" });
  await expect(record.getByText(/Reported/)).toBeVisible();
  await record.getByRole("button", { name: "Start payment review" }).click();
  await expect(record.getByText(/Pending review/)).toBeVisible();
  await record.getByText("Verify external payment", { exact: true }).click();
  await record.locator("details[open]").getByLabel("Reason").fill("Confirmed in bank statement");
  await record.getByRole("button", { name: "Confirm verification" }).click();
  await expect(record.getByText("Awaiting Stripe match")).toBeVisible();
  await expect(detail.getByRole("link", { name: "Open verified billing destination" })).toHaveCount(0);
  await expect(panel.getByText("External payment reconciliation pauses reminders.")).toBeVisible();
  await record.getByText("Revoke verification", { exact: true }).click();
  await record.getByLabel("Reason").fill("Duplicate bank statement");
  await record.getByRole("button", { name: "Confirm revocation" }).click();
  await expect(record.getByText(/Revoked/)).toBeVisible();
  await expect(detail.getByText(/External payment verification revoked/)).toBeVisible();
});

test("sample workbench works on a narrow viewport without an account", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/audit/demo");
  await expect(page.getByText("Sample Data", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Harbor Design/ }).click();
  await expect(page.getByText("Pause follow-up and review the dispute.")).toBeVisible();
  await expect(page.getByRole("link", { name: /payment|approve/i })).toHaveCount(0);
});

test("independent local dispute and payment promise remain visible through case changes", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "One-click demo login" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto("/dashboard/receivables");
  await page.locator("tbody a").first().click();
  const detail = page.getByRole("region", { name: "Invoice details" });
  await detail.getByText("Record payment promise", { exact: true }).click();
  const future = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  await detail.getByLabel("Promise date").fill(future);
  await detail.getByLabel(/Amount in minor units/).fill("1");
  await detail.getByRole("button", { name: "Save payment promise" }).click();
  await expect(detail.getByText(/Payment promise pauses reminders/)).toBeVisible();

  await detail.getByText("Open customer invoice dispute", { exact: true }).click();
  await detail.getByLabel("Dispute category").selectOption("po");
  await detail.getByRole("button", { name: "Save customer invoice dispute" }).click();
  await expect(detail.getByText(/Customer invoice dispute pauses reminders/)).toBeVisible();
  await detail.getByLabel("Resolution reason").fill("The purchase order was confirmed.");
  await detail.getByRole("button", { name: "Resolve customer invoice dispute" }).click();
  await expect(detail.getByText(/Customer invoice dispute pauses reminders/)).toHaveCount(0);
  await expect(detail.getByText(/Payment promise pauses reminders/)).toBeVisible();
  await expect(detail.getByRole("link", { name: "Open verified billing destination" })).toHaveCount(0);
  await expect(detail.getByText(/Customer dispute resolved/)).toBeVisible();
});

test("opens and dismisses mobile invoice details from a keyboard-accessible queue", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByRole("button", { name: "One-click demo login" }).click();
  await expect(page).toHaveURL(/\/dashboard\/receivables$/);
  const queue = page.getByRole("list", { name: "Receivables in this queue" });
  await queue.getByRole("link").first().press("Enter");
  await expect(page.getByRole("dialog", { name: "Invoice details" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Invoice details" })).toHaveCount(0);
  await expect(queue).toBeVisible();
});

test("workbench supports filtering, review, safe payment fallback and scoped detail", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "One-click demo login" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto("/dashboard/receivables");
  await expect(page.getByRole("heading", { name: "Receivables workbench" })).toBeVisible();
  const firstCase = page.locator("tbody a").first();
  await expect(firstCase).toBeVisible();
  const reference = (await firstCase.locator("..").getByText(/^in_/).textContent())!;
  await page.getByRole("textbox", { name: "Search" }).fill(reference);
  await page.getByRole("button", { name: "Filter" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await firstCase.click();
  const detail = page.getByRole("region", { name: "Invoice details" });
  await expect(detail.getByText(new RegExp(reference))).toBeVisible();
  await detail.getByRole("button", { name: "Mark reviewed" }).click();
  await expect(detail.getByRole("button", { name: "Mark reviewed" })).toHaveCount(0);
  await detail.getByRole("link", { name: "Back to queue" }).click();
  await expect(page.getByRole("textbox", { name: "Search" })).toHaveValue(reference);
  await firstCase.click();
  await detail.getByRole("link", { name: "Open verified billing destination" }).click();
  await expect(page.getByText(/No verified payment link is available/)).toBeVisible();
  const missing = "00000000-0000-4000-8000-000000000001";
  expect((await page.goto(`/dashboard/receivables?invoice=${missing}`))?.status()).toBe(404);
  expect((await page.goto(`/dashboard/invoices/${missing}/recovery`))?.status()).toBe(404);
});
