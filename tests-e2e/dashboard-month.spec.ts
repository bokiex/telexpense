import { expect, test } from "@playwright/test";

test("a failed month change does not relabel the previous month's budget", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("telexpense_api_key", "synthetic-month-key"));
  let initialMonth: string | null = null;
  await page.route("**/api/summary?*", (route) => {
    const month = new URL(route.request().url()).searchParams.get("month");
    initialMonth ??= month;
    if (month !== initialMonth) return route.fulfill({ status: 500, json: { error: "Could not load month." } });
    return route.fulfill({ json: {
      month, user: {}, categories: [], subcategories: [], daily: [], health: { ordinarySpentCents: 0 },
      storedCategories: [{ id: 1, sourceKey: "food", sourceName: "food", name: "Food", group: "Needs", color: "#4ade80", icon: "Wallet", active: true, subcategories: [] }],
      budgets: [{ category: "food", subcategoryId: null, budgetCents: 12345 }],
      incomeAllocation: { incomeCents: 0, spentCents: 0, savedCents: 0, unallocatedCents: 0 },
      spendingTrend: { daily: [], weekly: [], monthly: [] }, accounts: [], portfolioSnapshots: [], recurringRules: [], recent: []
    } });
  });
  await page.goto("/");
  await page.getByRole("navigation", { name: "App sections" }).getByRole("button", { name: "Graphs" }).click();
  await expect(page.getByRole("region", { name: "Budget split" })).toContainText("S$123.45");
  await page.getByRole("button", { name: "Next month" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Could not load month." })).toBeVisible();
  await expect(page.getByText("S$123.45", { exact: true })).toHaveCount(0);
});
