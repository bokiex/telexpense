import { expect, test } from "@playwright/test";

test("History includes recurring entries materialized by the first summary", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("telexpense_api_key", "synthetic-history-key"));
  let releaseSummary!: () => void;
  const wait = new Promise<void>((resolve) => { releaseSummary = resolve; });
  let materialized = false;
  await page.route("**/api/summary?*", async (route) => {
    const month = new URL(route.request().url()).searchParams.get("month");
    await wait;
    materialized = true;
    await route.fulfill({ json: {
      month, user: {}, categories: [], subcategories: [], budgets: [], storedCategories: [], accounts: [], recent: [], health: {},
      portfolioSnapshots: [], recurringRules: [], spendingTrend: { daily: [], weekly: [], monthly: [] }
    } });
  });
  let earlyHistoryRequest = false;
  await page.route("**/api/transactions/history?*", (route) => {
    const month = new URL(route.request().url()).searchParams.get("month");
    if (!materialized) earlyHistoryRequest = true;
    return route.fulfill({ json: {
      nextCursor: null, items: materialized ? [{ id: 1, kind: "expense", category: "food", subcategoryId: null,
        accountId: 1, description: "Materialized recurring expense", amountCents: -500, occurredOn: `${month}-01` }] : []
    } });
  });
  await page.goto("/");
  try {
    await page.getByRole("navigation", { name: "App sections" }).getByRole("button", { name: "History" }).click();
  } finally {
    releaseSummary();
  }
  await expect(page.getByText("Materialized recurring expense", { exact: true })).toBeVisible();
  expect(earlyHistoryRequest).toBe(false);
});
