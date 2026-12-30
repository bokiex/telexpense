import { expect, test } from "@playwright/test";

for (const viewport of [{ width: 320, height: 700 }, { width: 1440, height: 900 }]) {
  test(`redesigned dashboard works at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: viewport.width === 320 ? "reduce" : "no-preference" });
    await page.addInitScript(() => localStorage.setItem("telexpense_api_key", "synthetic-browser-test"));
    await page.route("**/api/summary?*", async (route) => {
      const month = new URL(route.request().url()).searchParams.get("month")!;
      const previous = new Date(`${month}-01T00:00:00Z`);
      previous.setUTCMonth(previous.getUTCMonth() - 1);
      const priorMonth = previous.toISOString().slice(0, 7);
      await route.fulfill({ json: {
        user: { firstName: "Test", username: null }, month,
        categories: [], subcategories: [], budgets: [], daily: [],
        health: { spentCents: 2500, ordinarySpentCents: 2500, savingsAllocatedCents: 1500, progressCents: 4000, daysLeft: 10 },
        incomeAllocation: { incomeCents: 10000, spentCents: 2500, savedCents: 1500, unallocatedCents: 6000 },
        spendingTrend: {
          daily: [{ periodStart: `${month}-01`, spentCents: 0 }, { periodStart: `${month}-02`, spentCents: 2500 }],
          weekly: [{ periodStart: `${month}-01`, spentCents: 2500 }],
          monthly: [{ periodStart: priorMonth, spentCents: 5000 }, { periodStart: month, spentCents: 2500 }]
        },
        storedCategories: Array.from({ length: 16 }, (_, index) => ({
          id: index + 1, sourceKey: `category-${index}`, sourceName: `Category ${index}`,
          name: `Category ${index}`, group: "Needs", color: "#9564ec", icon: "Utensils", active: true, subcategories: []
        })),
        accounts: [{ id: 1, accountKey: "test-card", name: "Test card", institution: null, accountType: "card",
          openingBalanceCents: -2500, balanceCents: -2500, color: "#9564ec", icon: "Card", active: true }],
        portfolioSnapshots: [], recurringRules: [], loanProgress: [], recent: []
      } });
    });
    await page.route("**/api/transactions/history?*", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
    await page.route("**/api/card-statements", (route) => route.fulfill({ json: { statements: [] } }));
    await page.goto("/");

    const nav = page.getByRole("navigation", { name: "App sections" });
    const spending = page.getByRole("region", { name: "Spent this month" });
    await expect(spending).toContainText("S$25.00");
    await expect(spending).toContainText("50.0% less than");
    if (viewport.width === 320) await expect(spending).not.toHaveAttribute("data-playing", "true");
    else await expect(spending).toHaveAttribute("data-playing", "true");
    await spending.getByRole("button", { name: "Hide spending total" }).click();
    await expect(spending).not.toContainText("S$25.00");
    await spending.getByRole("button", { name: "Show spending total" }).click();

    const monthControl = page.getByLabel("Month", { exact: true });
    const initialMonth = await monthControl.inputValue();
    await page.getByRole("button", { name: "Previous month" }).click();
    await expect(monthControl).not.toHaveValue(initialMonth);
    await page.getByRole("button", { name: "Next month" }).click();
    await expect(monthControl).toHaveValue(initialMonth);

    await nav.getByRole("button", { name: "Graphs" }).click();
    await expect(page.getByRole("main").getByRole("heading", { level: 2 })).toHaveText(["Income allocation", "Budget split", "Spending trend"]);
    await page.getByRole("button", { name: /^Saved \/ invested/ }).click();
    await expect(page.locator(".allocation-donut-total")).toContainText("S$15.00");
    await page.getByRole("radio", { name: "Daily" }).click();
    const plot = page.getByRole("slider", { name: "Spending data point" });
    await plot.focus();
    await plot.press("Home");
    await expect(plot).toHaveAttribute("aria-valuenow", "1");
    await plot.press("ArrowRight");
    await expect(plot).toHaveAttribute("aria-valuetext", /S\$25\.00/);

    await nav.getByRole("button", { name: "Budget" }).click();
    await expect(page.getByRole("heading", { name: "Monthly budget" })).toBeVisible();
    await nav.getByRole("button", { name: "Accounts" }).click();
    await expect(page.getByRole("heading", { name: "Net worth" })).toBeVisible();
    await page.getByRole("button", { name: "Add statement snapshot" }).click();
    const statement = page.getByRole("dialog", { name: "Add statement snapshot" });
    await expect(statement.getByLabel("Closing date")).toBeVisible();
    await statement.getByRole("button", { name: "Close" }).click();
    await expect(statement).toBeHidden();
    await page.getByRole("button", { name: "Add Account" }).click();
    let dialog = page.getByRole("dialog", { name: "Add Account" });
    const icons = dialog.getByRole("group", { name: "Icon choices" });
    await expect(icons.locator("svg use").first()).toHaveAttribute("href", /^\/finance-icons-v1\.svg#art-/);
    await dialog.getByRole("button", { name: "Scroll icon choices right" }).click();
    await expect.poll(() => icons.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
    await icons.getByRole("button", { name: "Plane" }).click();
    await expect(icons.getByRole("button", { name: "Plane" })).toHaveAttribute("aria-pressed", "true");
    const bounds = (await dialog.boundingBox())!;
    expect(Math.abs(bounds.x + bounds.width / 2 - viewport.width / 2)).toBeLessThan(4);
    expect(Math.abs(bounds.y + bounds.height / 2 - viewport.height / 2)).toBeLessThan(4);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await nav.getByRole("button", { name: "History" }).click();
    await page.getByRole("button", { name: "Add Transaction" }).click();
    dialog = page.getByRole("dialog", { name: "Add Transaction" });
    await dialog.getByRole("group", { name: "Category choices" }).getByRole("button", { name: "Category 15", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Category 15", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    const overflow = await page.evaluate(() => Array.from(document.querySelectorAll("body *")).filter((node) => node.getBoundingClientRect().right > innerWidth && !node.closest(".finance-picker-track")).map((node) => `${node.tagName}.${node.getAttribute("class")}`));
    expect(overflow).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
  });
}
