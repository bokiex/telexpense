import { expect, test } from "@playwright/test";

test("a key rejected by the server cannot reopen cached financial data", async ({ page }) => {
  let requests = 0;
  await page.addInitScript(() => {
    const month = new Date().toISOString().slice(0, 7);
    localStorage.setItem("telexpense_api_key", "expired-synthetic-key");
    localStorage.setItem(`telexpense:dashboard:v1:0:${month}`, JSON.stringify({
      version: 1, generation: 0, savedAt: Date.now(), value: {
        month, user: {}, categories: [], subcategories: [], budgets: [], storedCategories: [], accounts: [], recent: [],
        health: { ordinarySpentCents: 12345 }
      }
    }));
  });
  await page.route("**/api/summary?*", (route) => {
    requests++;
    return route.fulfill({ status: 401, json: { error: "Invalid API key." } });
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Unlock Dashboard" })).toBeVisible();
  await expect(page.getByText("S$123.45")).toHaveCount(0);
  expect(requests).toBeGreaterThan(0);
});
