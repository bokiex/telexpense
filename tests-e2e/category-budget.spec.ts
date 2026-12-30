import { expect, test } from "@playwright/test";
import { apiHeaders, launchAuthenticated } from "./auth";

test("renaming a category does not add a zero parent target over its child budgets", async ({ page, request }) => {
  const headers = apiHeaders();
  const month = new Date().toISOString().slice(0, 7);
  const category = {
    sourceKey: "child-only-fixture", sourceName: "child-only-fixture", name: "Child-only target", group: "Needs", color: "#4ade80", icon: "Wallet"
  };
  expect((await request.post("/api/categories", { headers, data: category })).status()).toBe(200);
  const child = await request.post("/api/categories", { headers, data: {
    ...category, action: "add-subcategory", subcategoryName: "Child target"
  } });
  expect(child.status()).toBe(200);
  const { id: subcategoryId } = await child.json();
  expect((await request.post("/api/budgets", { headers, data: {
    category: category.sourceName, month, amountCents: 10000, subcategoryId
  } })).status()).toBe(200);

  await launchAuthenticated(page);
  await page.getByRole("navigation", { name: "App sections" }).getByRole("button", { name: "Budget" }).click();
  await page.getByRole("button", { name: "Edit Child-only target" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit Category" });
  await dialog.getByLabel("Name", { exact: true }).fill("Renamed target");
  await dialog.getByRole("button", { name: "Save Category" }).click();
  await expect(dialog).toBeHidden();
  const summary = await request.get(`/api/summary?month=${month}`, { headers });
  expect(summary.status()).toBe(200);
  const { budgets } = await summary.json();
  expect(budgets.filter((budget: { category: string }) => budget.category === category.sourceName)).toEqual([
    expect.objectContaining({ subcategoryId, budgetCents: 10000 })
  ]);
});
